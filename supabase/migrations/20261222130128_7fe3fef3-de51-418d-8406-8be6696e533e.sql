
-- ============ TABLES ============
CREATE TABLE public.cards (
  id integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  question text NOT NULL,
  internal_category text NOT NULL,
  is_active boolean NOT NULL DEFAULT true
);
REVOKE ALL ON public.cards FROM anon, authenticated;
GRANT SELECT (id, question) ON public.cards TO authenticated;
GRANT ALL ON public.cards TO service_role;
ALTER TABLE public.cards ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signed-in guests can read question text" ON public.cards
  FOR SELECT TO authenticated USING (is_active);

CREATE TABLE public.game_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_code text NOT NULL UNIQUE,
  host_player_id uuid,
  status text NOT NULL DEFAULT 'lobby' CHECK (status IN ('lobby','playing','ended')),
  phase text NOT NULL DEFAULT 'instructions' CHECK (phase IN ('instructions','draw','select','predict','answer','conversation')),
  max_players integer NOT NULL DEFAULT 4 CHECK (max_players BETWEEN 2 AND 4),
  current_player_id uuid,
  answerer_player_id uuid,
  current_card_id integer REFERENCES public.cards(id),
  communication_mode text CHECK (communication_mode IN ('chat','chat_camera','call')),
  turn_number integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours')
);
CREATE INDEX game_rooms_expires_at_idx ON public.game_rooms (expires_at);

CREATE TABLE public.players (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.game_rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  display_name text NOT NULL,
  seat integer NOT NULL,
  connection_status text NOT NULL DEFAULT 'connected' CHECK (connection_status IN ('connected','left')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (room_id, user_id),
  UNIQUE (room_id, seat)
);
CREATE INDEX players_user_id_room_id_idx ON public.players (user_id, room_id);

ALTER TABLE public.game_rooms
  ADD CONSTRAINT game_rooms_host_fk FOREIGN KEY (host_player_id) REFERENCES public.players(id) ON DELETE SET NULL,
  ADD CONSTRAINT game_rooms_current_fk FOREIGN KEY (current_player_id) REFERENCES public.players(id) ON DELETE SET NULL,
  ADD CONSTRAINT game_rooms_answerer_fk FOREIGN KEY (answerer_player_id) REFERENCES public.players(id) ON DELETE SET NULL;

CREATE TABLE public.used_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.game_rooms(id) ON DELETE CASCADE,
  card_id integer NOT NULL REFERENCES public.cards(id),
  used_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (room_id, card_id)
);
CREATE INDEX used_cards_card_id_idx ON public.used_cards (card_id);

GRANT SELECT ON public.game_rooms, public.players TO authenticated;
GRANT ALL ON public.game_rooms, public.players, public.used_cards TO service_role;

ALTER TABLE public.game_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.used_cards ENABLE ROW LEVEL SECURITY;

-- ============ MEMBERSHIP HELPER ============
CREATE FUNCTION public.my_room_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT room_id FROM public.players WHERE user_id = auth.uid() AND connection_status <> 'left'
$$;
REVOKE EXECUTE ON FUNCTION public.my_room_ids() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_room_ids() TO authenticated, service_role;

CREATE POLICY "Members can see their room" ON public.game_rooms
  FOR SELECT TO authenticated USING (id IN (SELECT public.my_room_ids()));
CREATE POLICY "Members can see players in their room" ON public.players
  FOR SELECT TO authenticated USING (room_id IN (SELECT public.my_room_ids()));
CREATE POLICY "No direct access to used cards" ON public.used_cards
  FOR SELECT TO authenticated USING (false);

-- ============ REALTIME ============
ALTER PUBLICATION supabase_realtime ADD TABLE public.game_rooms;
ALTER PUBLICATION supabase_realtime ADD TABLE public.players;

CREATE POLICY "Room members can listen to their room channel" ON realtime.messages
  FOR SELECT TO authenticated
  USING (realtime.topic() IN (SELECT 'room:' || r::text FROM public.my_room_ids() AS r));
CREATE POLICY "Room members can send to their room channel" ON realtime.messages
  FOR INSERT TO authenticated
  WITH CHECK (realtime.topic() IN (SELECT 'room:' || r::text FROM public.my_room_ids() AS r));

-- ============ INTERNAL HELPERS ============
CREATE FUNCTION public._lock_room(p_room uuid) RETURNS public.game_rooms
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.game_rooms;
BEGIN
  SELECT * INTO r FROM public.game_rooms WHERE id = p_room FOR UPDATE;
  IF NOT FOUND OR r.expires_at < now() THEN RAISE EXCEPTION 'ROOM_NOT_FOUND'; END IF;
  RETURN r;
END $$;

CREATE FUNCTION public._me(p_room uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE pid uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'NOT_SIGNED_IN'; END IF;
  SELECT id INTO pid FROM public.players
   WHERE room_id = p_room AND user_id = auth.uid() AND connection_status <> 'left';
  IF pid IS NULL THEN RAISE EXCEPTION 'NOT_A_MEMBER'; END IF;
  UPDATE public.players SET last_seen_at = now() WHERE id = pid AND last_seen_at < now() - interval '10 seconds';
  RETURN pid;
END $$;

CREATE FUNCTION public._is_absent(p_player uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p_player IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.players
     WHERE id = p_player AND connection_status <> 'left' AND last_seen_at > now() - interval '60 seconds')
$$;

-- next present player after the given one, in seat order; falls back to any non-left player
CREATE FUNCTION public._next_player(p_room uuid, p_after uuid) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE cur_seat integer; nxt uuid;
BEGIN
  SELECT seat INTO cur_seat FROM public.players WHERE id = p_after;
  cur_seat := COALESCE(cur_seat, 0);
  SELECT id INTO nxt FROM public.players
   WHERE room_id = p_room AND connection_status <> 'left' AND last_seen_at > now() - interval '60 seconds' AND id IS DISTINCT FROM p_after
   ORDER BY (seat > cur_seat) DESC, seat ASC LIMIT 1;
  IF nxt IS NULL THEN
    SELECT id INTO nxt FROM public.players
     WHERE room_id = p_room AND connection_status <> 'left' AND id IS DISTINCT FROM p_after
     ORDER BY (seat > cur_seat) DESC, seat ASC LIMIT 1;
  END IF;
  RETURN COALESCE(nxt, p_after);
END $$;

REVOKE EXECUTE ON FUNCTION public._lock_room(uuid), public._me(uuid), public._is_absent(uuid), public._next_player(uuid, uuid) FROM public, anon, authenticated;

-- ============ ROOM LIFECYCLE ============
CREATE FUNCTION public.create_room(p_name text, p_max integer) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  bytes bytea; code text; i integer; rid uuid; pid uuid; nm text := btrim(COALESCE(p_name, ''));
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'NOT_SIGNED_IN'; END IF;
  IF char_length(nm) < 1 OR char_length(nm) > 24 THEN RAISE EXCEPTION 'INVALID_NAME'; END IF;
  IF p_max IS NULL OR p_max < 2 OR p_max > 4 THEN RAISE EXCEPTION 'INVALID_MAX_PLAYERS'; END IF;
  DELETE FROM public.game_rooms WHERE expires_at < now();
  LOOP
    bytes := uuid_send(gen_random_uuid());
    code := '';
    FOR i IN 0..7 LOOP
      code := code || substr(alphabet, (get_byte(bytes, i) % 32) + 1, 1);
    END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.game_rooms WHERE room_code = code);
  END LOOP;
  INSERT INTO public.game_rooms (room_code, max_players) VALUES (code, p_max) RETURNING id INTO rid;
  INSERT INTO public.players (room_id, user_id, display_name, seat) VALUES (rid, auth.uid(), nm, 1) RETURNING id INTO pid;
  UPDATE public.game_rooms SET host_player_id = pid WHERE id = rid;
  RETURN code;
END $$;

CREATE FUNCTION public.join_room(p_code text, p_name text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  code text := upper(regexp_replace(COALESCE(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  nm text := btrim(COALESCE(p_name, ''));
  r public.game_rooms; existing public.players; cnt integer; nseat integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'NOT_SIGNED_IN'; END IF;
  IF char_length(nm) < 1 OR char_length(nm) > 24 THEN RAISE EXCEPTION 'INVALID_NAME'; END IF;
  SELECT * INTO r FROM public.game_rooms WHERE room_code = code FOR UPDATE;
  IF NOT FOUND OR r.expires_at < now() THEN RAISE EXCEPTION 'ROOM_NOT_FOUND'; END IF;
  SELECT * INTO existing FROM public.players WHERE room_id = r.id AND user_id = auth.uid();
  IF FOUND AND existing.connection_status <> 'left' THEN
    UPDATE public.players SET display_name = nm, last_seen_at = now() WHERE id = existing.id;
    RETURN r.room_code;
  END IF;
  IF r.status <> 'lobby' THEN RAISE EXCEPTION 'GAME_IN_PROGRESS'; END IF;
  SELECT count(*) INTO cnt FROM public.players WHERE room_id = r.id AND connection_status <> 'left';
  IF cnt >= r.max_players THEN RAISE EXCEPTION 'ROOM_FULL'; END IF;
  IF existing.id IS NOT NULL THEN
    UPDATE public.players SET display_name = nm, connection_status = 'connected', last_seen_at = now() WHERE id = existing.id;
  ELSE
    SELECT COALESCE(max(seat), 0) + 1 INTO nseat FROM public.players WHERE room_id = r.id;
    INSERT INTO public.players (room_id, user_id, display_name, seat) VALUES (r.id, auth.uid(), nm, nseat);
  END IF;
  IF public._is_absent(r.host_player_id) AND cnt = 0 THEN
    UPDATE public.game_rooms SET host_player_id = (SELECT id FROM public.players WHERE room_id = r.id AND user_id = auth.uid()) WHERE id = r.id;
  END IF;
  RETURN r.room_code;
END $$;

CREATE FUNCTION public.heartbeat(p_room uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.players SET last_seen_at = now()
   WHERE room_id = p_room AND user_id = auth.uid() AND connection_status <> 'left';
END $$;

CREATE FUNCTION public.leave_room(p_room uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.game_rooms; me uuid; nxt uuid;
BEGIN
  r := public._lock_room(p_room);
  me := public._me(p_room);
  nxt := public._next_player(p_room, me);
  UPDATE public.players SET connection_status = 'left' WHERE id = me;
  IF nxt = me THEN
    DELETE FROM public.game_rooms WHERE id = p_room;
    RETURN;
  END IF;
  IF r.host_player_id = me THEN
    UPDATE public.game_rooms SET host_player_id = nxt WHERE id = p_room;
  END IF;
  IF r.status = 'playing' AND (r.current_player_id = me OR r.answerer_player_id = me) THEN
    UPDATE public.game_rooms
       SET current_player_id = CASE WHEN r.current_player_id = me THEN nxt ELSE r.current_player_id END,
           answerer_player_id = NULL, current_card_id = NULL, phase = 'draw'
     WHERE id = p_room;
  END IF;
END $$;

CREATE FUNCTION public.claim_host(p_room uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.game_rooms; me uuid;
BEGIN
  r := public._lock_room(p_room);
  me := public._me(p_room);
  IF NOT public._is_absent(r.host_player_id) THEN RAISE EXCEPTION 'HOST_PRESENT'; END IF;
  UPDATE public.game_rooms SET host_player_id = me WHERE id = p_room;
END $$;

CREATE FUNCTION public.set_communication_mode(p_room uuid, p_mode text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.game_rooms; me uuid;
BEGIN
  r := public._lock_room(p_room);
  me := public._me(p_room);
  IF r.host_player_id IS DISTINCT FROM me THEN RAISE EXCEPTION 'HOST_ONLY'; END IF;
  IF r.status <> 'lobby' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF p_mode NOT IN ('chat','chat_camera','call') THEN RAISE EXCEPTION 'INVALID_MODE'; END IF;
  UPDATE public.game_rooms SET communication_mode = p_mode WHERE id = p_room;
END $$;

CREATE FUNCTION public.start_game(p_room uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.game_rooms; me uuid; cnt integer; first_player uuid;
BEGIN
  r := public._lock_room(p_room);
  me := public._me(p_room);
  IF r.host_player_id IS DISTINCT FROM me THEN RAISE EXCEPTION 'HOST_ONLY'; END IF;
  IF r.status <> 'lobby' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF r.communication_mode IS NULL THEN RAISE EXCEPTION 'MODE_REQUIRED'; END IF;
  SELECT count(*) INTO cnt FROM public.players WHERE room_id = p_room AND connection_status <> 'left';
  IF cnt < 2 THEN RAISE EXCEPTION 'NOT_ENOUGH_PLAYERS'; END IF;
  SELECT id INTO first_player FROM public.players WHERE room_id = p_room AND connection_status <> 'left' ORDER BY seat LIMIT 1;
  DELETE FROM public.used_cards WHERE room_id = p_room;
  UPDATE public.game_rooms
     SET status = 'playing', phase = 'instructions', current_player_id = first_player,
         answerer_player_id = NULL, current_card_id = NULL, turn_number = 0
   WHERE id = p_room;
END $$;

-- ============ TURN SEQUENCE ============
CREATE FUNCTION public.begin_play(p_room uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.game_rooms; me uuid;
BEGIN
  r := public._lock_room(p_room);
  me := public._me(p_room);
  IF r.status <> 'playing' OR r.phase <> 'instructions' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF me IS DISTINCT FROM r.current_player_id AND me IS DISTINCT FROM r.host_player_id THEN RAISE EXCEPTION 'NOT_YOUR_TURN'; END IF;
  UPDATE public.game_rooms SET phase = 'draw' WHERE id = p_room;
END $$;

CREATE FUNCTION public.draw_card(p_room uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.game_rooms; me uuid; cid integer;
BEGIN
  r := public._lock_room(p_room);
  me := public._me(p_room);
  IF r.status <> 'playing' OR r.phase <> 'draw' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF me IS DISTINCT FROM r.current_player_id THEN RAISE EXCEPTION 'NOT_YOUR_TURN'; END IF;
  SELECT c.id INTO cid FROM public.cards c
   WHERE c.is_active AND NOT EXISTS (SELECT 1 FROM public.used_cards u WHERE u.room_id = p_room AND u.card_id = c.id)
   ORDER BY random() LIMIT 1;
  IF cid IS NULL THEN
    UPDATE public.game_rooms SET status = 'ended', current_card_id = NULL, answerer_player_id = NULL WHERE id = p_room;
    RETURN;
  END IF;
  INSERT INTO public.used_cards (room_id, card_id) VALUES (p_room, cid);
  UPDATE public.game_rooms
     SET current_card_id = cid, answerer_player_id = NULL, phase = 'select', turn_number = r.turn_number + 1
   WHERE id = p_room;
END $$;

CREATE FUNCTION public.select_answerer(p_room uuid, p_player uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.game_rooms; me uuid;
BEGIN
  r := public._lock_room(p_room);
  me := public._me(p_room);
  IF r.status <> 'playing' OR r.phase <> 'select' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF me IS DISTINCT FROM r.current_player_id THEN RAISE EXCEPTION 'NOT_YOUR_TURN'; END IF;
  IF p_player = me OR NOT EXISTS (
    SELECT 1 FROM public.players WHERE id = p_player AND room_id = p_room AND connection_status <> 'left'
  ) THEN RAISE EXCEPTION 'INVALID_PLAYER'; END IF;
  UPDATE public.game_rooms SET answerer_player_id = p_player, phase = 'predict' WHERE id = p_room;
END $$;

CREATE FUNCTION public.complete_prediction(p_room uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.game_rooms; me uuid;
BEGIN
  r := public._lock_room(p_room);
  me := public._me(p_room);
  IF r.status <> 'playing' OR r.phase <> 'predict' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF me IS DISTINCT FROM r.current_player_id THEN RAISE EXCEPTION 'NOT_YOUR_TURN'; END IF;
  UPDATE public.game_rooms SET phase = 'answer' WHERE id = p_room;
END $$;

CREATE FUNCTION public.complete_answer(p_room uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.game_rooms; me uuid;
BEGIN
  r := public._lock_room(p_room);
  me := public._me(p_room);
  IF r.status <> 'playing' OR r.phase <> 'answer' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF me IS DISTINCT FROM r.answerer_player_id AND NOT public._is_absent(r.answerer_player_id) THEN RAISE EXCEPTION 'NOT_YOUR_TURN'; END IF;
  UPDATE public.game_rooms SET phase = 'conversation' WHERE id = p_room;
END $$;

CREATE FUNCTION public.next_turn(p_room uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.game_rooms; me uuid;
BEGIN
  r := public._lock_room(p_room);
  me := public._me(p_room);
  IF r.status <> 'playing' OR r.phase <> 'conversation' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF me IS DISTINCT FROM r.current_player_id AND NOT public._is_absent(r.current_player_id) THEN RAISE EXCEPTION 'NOT_YOUR_TURN'; END IF;
  UPDATE public.game_rooms
     SET current_player_id = public._next_player(p_room, r.current_player_id),
         answerer_player_id = NULL, current_card_id = NULL, phase = 'draw'
   WHERE id = p_room;
END $$;

-- when the person whose move it is has dropped out, anyone present can move the game on
CREATE FUNCTION public.recover_turn(p_room uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.game_rooms; me uuid;
BEGIN
  r := public._lock_room(p_room);
  me := public._me(p_room);
  IF r.status <> 'playing' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  IF NOT (public._is_absent(r.current_player_id)
          OR (r.phase IN ('predict','answer') AND public._is_absent(r.answerer_player_id))) THEN
    RAISE EXCEPTION 'PLAYER_PRESENT';
  END IF;
  UPDATE public.game_rooms
     SET current_player_id = CASE WHEN public._is_absent(r.current_player_id)
                                  THEN public._next_player(p_room, r.current_player_id) ELSE r.current_player_id END,
         answerer_player_id = NULL, current_card_id = NULL,
         phase = CASE WHEN r.phase = 'instructions' THEN 'instructions' ELSE 'draw' END
   WHERE id = p_room;
END $$;

CREATE FUNCTION public.end_session(p_room uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.game_rooms; me uuid;
BEGIN
  r := public._lock_room(p_room);
  me := public._me(p_room);
  IF r.host_player_id IS DISTINCT FROM me THEN RAISE EXCEPTION 'HOST_ONLY'; END IF;
  IF r.status <> 'playing' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  UPDATE public.game_rooms SET status = 'ended', current_card_id = NULL, answerer_player_id = NULL WHERE id = p_room;
END $$;

CREATE FUNCTION public.return_to_lobby(p_room uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.game_rooms; me uuid;
BEGIN
  r := public._lock_room(p_room);
  me := public._me(p_room);
  IF r.host_player_id IS DISTINCT FROM me THEN RAISE EXCEPTION 'HOST_ONLY'; END IF;
  IF r.status <> 'ended' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  DELETE FROM public.used_cards WHERE room_id = p_room;
  UPDATE public.game_rooms
     SET status = 'lobby', phase = 'instructions', current_player_id = NULL, answerer_player_id = NULL,
         current_card_id = NULL, turn_number = 0, expires_at = now() + interval '24 hours'
   WHERE id = p_room;
END $$;

REVOKE EXECUTE ON FUNCTION
  public.create_room(text, integer), public.join_room(text, text), public.heartbeat(uuid), public.leave_room(uuid),
  public.claim_host(uuid), public.set_communication_mode(uuid, text), public.start_game(uuid), public.begin_play(uuid),
  public.draw_card(uuid), public.select_answerer(uuid, uuid), public.complete_prediction(uuid), public.complete_answer(uuid),
  public.next_turn(uuid), public.recover_turn(uuid), public.end_session(uuid), public.return_to_lobby(uuid)
FROM public, anon;
GRANT EXECUTE ON FUNCTION
  public.create_room(text, integer), public.join_room(text, text), public.heartbeat(uuid), public.leave_room(uuid),
  public.claim_host(uuid), public.set_communication_mode(uuid, text), public.start_game(uuid), public.begin_play(uuid),
  public.draw_card(uuid), public.select_answerer(uuid, uuid), public.complete_prediction(uuid), public.complete_answer(uuid),
  public.next_turn(uuid), public.recover_turn(uuid), public.end_session(uuid), public.return_to_lobby(uuid)
TO authenticated;

-- ============ THE DECK: 120 QUESTIONS (BULGARIAN) ============
INSERT INTO public.cards (internal_category, question) VALUES
('identity','Коя твоя черта според теб хората тълкуват погрешно най-често?'),
('identity','Кое е правилото, по което живееш, но никога не си изричал на глас?'),
('identity','Кога за последно промени мнението си за нещо важно?'),
('identity','На кой комплимент ти е най-трудно да повярваш?'),
('identity','Коя част от себе си е трябвало да изградиш, вместо да се родиш с нея?'),
('identity','Ако най-близките ти приятели те опишат с три думи, коя от тях би те подразнила?'),
('identity','Какво правиш, когато никой не те гледа, което казва най-много за теб?'),
('identity','От коя амбиция си се отказал тихомълком – и липсва ли ти?'),
('identity','От какво те е страх повече: да си обикновен човек или да останеш неразбран?'),
('identity','Кое противоречие в себе си вече не се опитваш да разрешиш?'),
('identity','Кой свой навик би защитил, макар да знаеш, че не ти е полезен?'),
('identity','В какво вярваше за себе си като тийнейджър, което се оказа невярно?'),
('identity','Когато влезеш в стая, пълна с непознати, коя твоя версия се появява?'),
('identity','Кое е единственото нещо, което никога не би променил в себе си, колкото и мило да те помолят?'),
('identity','Коя от силните ти страни ти струва най-скъпо?'),
('identity','Как се държиш, когато губиш спор, който знаеш, че заслужаваш да загубиш?'),
('identity','Какво би направил с една година, в която никой не очаква нищо от теб?'),
('identity','Когато инстинктът и разумът ти не са на едно мнение, кой обикновено печели?'),
('identity','С какво се гордееш, но рядко имаш повод да го споменеш?'),
('identity','Ако можеш да запазиш само едно, кое ще е: да те уважават, да те харесват или да си свободен?'),

('love','Какво означава за теб обвързването, когато никой не е давал обещания?'),
('love','Моногамия, отворена връзка, полиамория или нещо, което тепърва трябва да измислиш: кое ти пасва най-добре в момента?'),
('love','Искаш ли деца – и променял ли се е някога отговорът ти?'),
('love','Ако си се представиш като родител, какъв родител виждаш?'),
('love','Как би се чувствал да отглеждаш дете, което не е биологично твое?'),
('love','Бракът е нещо, което искаш, нещо, към което си безразличен, или нещо, което предпочиташ да избегнеш?'),
('love','Какво те кара да се почувстваш обичан по-бързо от всичко друго?'),
('love','Какво правиш с ревността, когато се появи?'),
('love','От колко усамотение имаш нужда, за да останеш себе си, когато си близък с някого?'),
('love','Какво трябва да направи някой, за да се почувстваш напълно избран?'),
('love','Коя семейна традиция би запазил и коя би приключила с теб?'),
('love','Кое е най-дребното нещо, което може да сложи край на една връзка за теб?'),
('love','Би ли могъл да обичаш човек, чиято представа за бъдещето няма нищо общо с твоята?'),
('love','Когато се влюбваш, какво те издава?'),
('love','На какво те научиха за любовта хората, които са те отгледали, от което после е трябвало да се отучиш?'),
('love','Ако любим човек те помоли да отворите връзката, каква би била първата ти честна реакция?'),
('love','Колко души според теб може истински да обича един човек по едно и също време?'),
('love','В живота, който си представяш след десет години, колко деца има, ако изобщо има?'),
('love','Какво би те накарало да кажеш за една връзка „това може да продължи“?'),
('love','Кое е по-важно за теб в любовта: да те познават дълбоко или да те оставят свободен?'),

('intimacy','Какво те кара да се чувстваш желан?'),
('intimacy','Колко лесно ти е да кажеш на глас какво искаш в леглото?'),
('intimacy','Коя фантазия предпочиташ да си остане фантазия?'),
('intimacy','Има ли фантазия, която наистина би искал да опиташ с подходящия човек?'),
('intimacy','В интимни ситуации клониш ли към това да поемаш контрола, да го отстъпваш или да се редувате?'),
('intimacy','Как се отнасяш към БДСМ: с любопитство, с опит, с безразличие, или не е за теб?'),
('intimacy','Въжета и връзване, като шибари: предпочиташ да връзваш, да те връзват, да гледаш или да пропуснеш?'),
('intimacy','Как предпочиташ да те питат за съгласие: с ясни думи или по начин, който не прекъсва момента?'),
('intimacy','Коя граница в секса никога не подлежи на преговори за теб?'),
('intimacy','Има ли фетиш или кинк, който те интригува, дори никога да не си го изследвал?'),
('intimacy','Какво те привлича в един човек преди всичко физическо?'),
('intimacy','Честно, колко важен е сексът за теб в една близка връзка?'),
('intimacy','Какво ти помага лесно да кажеш „спри“ или „не така“ – и какво го прави трудно?'),
('intimacy','Коя форма на близост, която не е секс, е най-важна за теб?'),
('intimacy','Как реагираш, когато някой сподели желание, което ти нямаш?'),
('intimacy','Какво някога беше сигурен, че никога няма да опиташ, а сега вече не си толкова сигурен?'),
('intimacy','Колко трябва да имаш доверие на някого, преди да спиш с него?'),
('intimacy','Кога предпочиташ да говориш за секс: преди, след това или изобщо не?'),
('intimacy','Как изглеждат в идеалния случай минутите веднага след секса за теб?'),
('intimacy','Има ли нещо за сексуалността ти, което си разбрал по-късно, отколкото би искал?'),

('trust','Какво трябва да направи някой, за да спечели доверието ти – и колко време отнема?'),
('trust','Би ли могъл да простиш предателство и от какво би зависело?'),
('trust','Когато се почувстваш наранен, какво правиш първо: замълчаваш, казваш го или се преструваш, че всичко е наред?'),
('trust','Кой страх е повлиял на повече от решенията ти, отколкото би искал?'),
('trust','Кое е най-трудното нещо, за което можеш да помолиш?'),
('trust','Колко лесно позволяваш на другите да те видят да плачеш?'),
('trust','Какво те кара да се чувстваш достатъчно сигурен, за да бъдеш напълно честен?'),
('trust','Коя своя несигурност криеш най-добре?'),
('trust','Насред конфликт от какво имаш най-голяма нужда да направи другият човек?'),
('trust','Има ли истина, която предпочиташ да не ти казват?'),
('trust','Как даваш на някого да разбере, че е прекрачил граница с теб?'),
('trust','Какво правиш, когато някой ти довери тайна, която е тежка за носене?'),
('trust','Имаш ли доверие на хората, докато не ти дадат причина да нямаш, или обратното?'),
('trust','Кое ти тежи повече: извинение, което още чакаш, или такова, което още дължиш?'),
('trust','По какво може да се разбере, че не си добре, когато казваш, че си?'),
('trust','Какво те кара да се отдръпваш от хората, на които държиш?'),
('trust','Как се изправяш отново на крака, след като нещо наистина те е съборило?'),
('trust','С коя емоция у друг човек ти е най-трудно да останеш?'),
('trust','Болезнена истина: искаш я веднага или в подходящия момент?'),
('trust','На какво те научи за теб самия последният път, когато беше истински ядосан?'),

('lifestyle','Колко пари биха били „достатъчно“ за теб и какво би спрял да правиш, щом ги имаш?'),
('lifestyle','Как би изглеждал успехът за теб, ако никой друг никога не го види?'),
('lifestyle','Какво очакваш от приятел, което никога не би очаквал от друг човек?'),
('lifestyle','Работа, която обичаш, със скромно заплащане, или работа, която търпиш, с много пари: кое избираш?'),
('lifestyle','Кое обществено очакване тихомълком отказваш да изпълниш?'),
('lifestyle','Къде би живял, ако нищо не те връзваше никъде?'),
('lifestyle','Как прекарваш свободен ден, за който не дължиш обяснение на никого?'),
('lifestyle','Когато едно приятелство започне да избледнява, бориш ли се за него или го пускаш?'),
('lifestyle','За какво харчиш пари без капка вина?'),
('lifestyle','Какво дължиш на хората около себе си – и какво не им дължиш?'),
('lifestyle','Как пътуваш: с план, с неясна посока или случайно?'),
('lifestyle','Коя част от културата или възпитанието си носиш с гордост?'),
('lifestyle','Какво би направил, ако успехът на близък приятел събуди завист у теб?'),
('lifestyle','По какво би разбрал, че работата е взела твърде много от живота ти?'),
('lifestyle','Би ли дал на приятел сериозна сума назаем и какво би променило това между вас?'),
('lifestyle','Коя свобода е най-важна за теб: времето, парите, движението или мнението?'),
('lifestyle','Загубата на кой ежедневен ритуал би те разстроила най-много?'),
('lifestyle','Чие мнение за житейските ти избори все още има значение за теб?'),
('lifestyle','Какво според теб бъркат повечето хора на твоята възраст?'),
('lifestyle','Предпочиташ да те познават мнозина или да си незаменим за малцина?'),

('curiosity','Можеш да четеш мислите на един човек за един-единствен ден. Правиш ли го – и чии?'),
('curiosity','Намираш писмо, което не е адресирано до теб, но явно е за теб. Четеш ли го?'),
('curiosity','Ако можеше да изживееш отново една година от живота си, без да променяш нищо, коя година би била?'),
('curiosity','Подават ти запечатан плик с точната дата на смъртта ти. Какво правиш с него?'),
('curiosity','Кое твое мнение би ти докарало неприятности на повечето маси за вечеря?'),
('curiosity','Докъде би стигнал в нарушаването на закона заради човек, когото обичаш?'),
('curiosity','Ако можеше да прекараш една седмица като другия пол, кое е първото нещо, което би искал да разбереш?'),
('curiosity','Коя лъжа смяташ за напълно приемлива?'),
('curiosity','Можеш да изтриеш напълно един спомен. Използваш ли тази възможност?'),
('curiosity','Ако никой никога не можеше да разбере, кое е първото нещо, което би си позволил?'),
('curiosity','Предлагат ти живот с двойно повече щастие, но ще забравиш всички, които познаваш сега. Приемаш ли?'),
('curiosity','Кое е най-нелепото нещо, което би направил за голяма сума пари?'),
('curiosity','Ако животът ти вървеше с предупредителен етикет, какво щеше да пише на него?'),
('curiosity','Би ли искал да знаеш всичко, което хората, с които играеш в момента, мислят за теб?'),
('curiosity','Кое правило на доброто възпитание би отменил още утре?'),
('curiosity','Получаваш един честен отговор на който и да е въпрос за бъдещето си. Какво питаш?'),
('curiosity','Кое ти се струва смешно, а вероятно не би трябвало?'),
('curiosity','Ако трябваше да изчезнеш и да започнеш отначало някъде, в кого би се превърнал?'),
('curiosity','Ако предадеш доверието на един приятел, ще спасиш петима непознати, а приятелят никога няма да разбере. Правиш ли го?'),
('curiosity','Какво би искал да опиташ веднъж, ако знаеш, че никога няма да се налага да си го признаеш?');
