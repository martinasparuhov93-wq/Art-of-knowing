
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

-- ============ THE DECK: 120 QUESTIONS ============
INSERT INTO public.cards (internal_category, question) VALUES
('identity','Which of your traits do you think people misread most often?'),
('identity','What''s a rule you live by that you''ve never said out loud?'),
('identity','When did you last change your mind about something that mattered?'),
('identity','Which compliment do you find hardest to believe?'),
('identity','What part of yourself did you have to grow into, rather than being born with it?'),
('identity','If your closest friends described you in three words, which word would annoy you?'),
('identity','What do you do when nobody is watching that says the most about you?'),
('identity','Which ambition have you quietly given up on — and do you miss it?'),
('identity','Are you more afraid of being ordinary or of being misunderstood?'),
('identity','What''s a contradiction in you that you''ve stopped trying to resolve?'),
('identity','Which habit would you defend, even though you know it isn''t good for you?'),
('identity','What did you believe about yourself as a teenager that turned out to be wrong?'),
('identity','When you walk into a room full of strangers, which version of you shows up?'),
('identity','What is the one thing you would never change about yourself, however nicely you were asked?'),
('identity','Which of your strengths costs you the most?'),
('identity','How do you behave when you''re losing an argument you know you deserve to lose?'),
('identity','What would you do with a year in which nobody expected anything from you?'),
('identity','When your instinct and your reasoning disagree, which one usually wins?'),
('identity','What are you proud of that you rarely get the chance to mention?'),
('identity','If you could keep only one, which would it be: being respected, being liked, or being free?'),

('love','What does commitment mean to you when nobody has made any promises?'),
('love','Monogamy, an open relationship, polyamory, or something you''d have to invent: which fits you best right now?'),
('love','Do you want children — and has your answer ever changed?'),
('love','If you imagine yourself as a parent, what kind of parent do you see?'),
('love','How would you feel about raising a child who isn''t biologically yours?'),
('love','Is marriage something you want, something you''re indifferent to, or something you''d rather avoid?'),
('love','What makes you feel loved faster than anything else?'),
('love','What do you do with jealousy when it shows up?'),
('love','How much solitude do you need to stay yourself when you''re close to someone?'),
('love','What would someone have to do for you to feel completely chosen?'),
('love','Which family tradition would you keep, and which one would end with you?'),
('love','What''s the smallest thing that could end a relationship for you?'),
('love','Could you love someone whose picture of the future looks nothing like yours?'),
('love','When you''re falling for someone, what gives you away?'),
('love','What did the people who raised you teach you about love that you later had to unlearn?'),
('love','If someone you loved asked to open the relationship, what would your first honest reaction be?'),
('love','How many people do you think one person can truly love at the same time?'),
('love','In the life you picture ten years from now, how many children are in it, if any?'),
('love','What would make you say "this could last" about a relationship?'),
('love','Which matters more to you in love: being deeply known or being left free?'),

('intimacy','What makes you feel desired?'),
('intimacy','How easy is it for you to say out loud what you want in bed?'),
('intimacy','What''s a fantasy you''d rather keep as a fantasy?'),
('intimacy','Is there a fantasy you''d actually like to try with the right person?'),
('intimacy','In intimate situations, do you lean toward taking control, giving it up, or switching?'),
('intimacy','How do you feel about BDSM: curious, experienced, indifferent, or not for you?'),
('intimacy','Rope and restraint, like shibari: would you rather tie, be tied, watch, or pass?'),
('intimacy','How do you like to be asked for consent: in plain words, or in a way that doesn''t interrupt the moment?'),
('intimacy','What''s a boundary in sex that you never negotiate?'),
('intimacy','Is there a fetish or kink you find intriguing, even if you''ve never explored it?'),
('intimacy','What attracts you to a person before anything physical does?'),
('intimacy','Honestly, how important is sex to you in a close relationship?'),
('intimacy','What makes it easy for you to say "stop" or "not like that" — and what makes it hard?'),
('intimacy','Which form of intimacy that isn''t sex matters most to you?'),
('intimacy','How do you react when someone shares a desire you don''t have?'),
('intimacy','What were you once sure you''d never try, and now aren''t so sure about?'),
('intimacy','How much do you need to trust someone before you sleep with them?'),
('intimacy','When do you prefer to talk about sex: before, afterwards, or not at all?'),
('intimacy','What do the minutes right after sex ideally look like for you?'),
('intimacy','Is there something about your sexuality that you understood later than you would have liked?'),

('trust','What does someone have to do to earn your trust — and how long does it take?'),
('trust','Could you forgive a betrayal, and what would it depend on?'),
('trust','When you feel hurt, what do you do first: go quiet, speak up, or pretend it''s fine?'),
('trust','Which fear has shaped more of your decisions than you''d like?'),
('trust','What''s the hardest thing for you to ask for?'),
('trust','How easily do you let other people see you cry?'),
('trust','What makes you feel safe enough to be completely honest?'),
('trust','Which of your insecurities do you hide best?'),
('trust','In the middle of a conflict, what do you most need the other person to do?'),
('trust','Is there a kind of truth you''d rather not be told?'),
('trust','How do you let someone know they''ve crossed a line with you?'),
('trust','What do you do when someone trusts you with a secret that''s heavy to carry?'),
('trust','Do you trust people until they give you a reason not to, or the other way round?'),
('trust','Which weighs on you more: an apology you''re still waiting for, or one you still owe?'),
('trust','How can someone tell you''re not okay when you say that you are?'),
('trust','What makes you pull away from people you care about?'),
('trust','How do you get back on your feet after something has really knocked you down?'),
('trust','Which emotion do you find hardest to stay with in someone else?'),
('trust','A painful truth: do you want it immediately or at the right moment?'),
('trust','What did the last time you were truly angry teach you about yourself?'),

('lifestyle','How much money would be "enough" for you, and what would you stop doing once you had it?'),
('lifestyle','What would success look like for you if nobody else ever saw it?'),
('lifestyle','What do you expect from a friend that you''d never expect from anyone else?'),
('lifestyle','Work you love with modest pay, or work you tolerate with a lot of it: which do you choose?'),
('lifestyle','Which social expectation do you quietly refuse to meet?'),
('lifestyle','Where would you live if nothing tied you to anywhere?'),
('lifestyle','How do you spend a free day that you don''t have to explain to anyone?'),
('lifestyle','When a friendship starts to fade, do you fight for it or let it go?'),
('lifestyle','What do you spend money on without a trace of guilt?'),
('lifestyle','What do you owe the people around you — and what don''t you owe them?'),
('lifestyle','How do you travel: with a plan, with a vague direction, or by accident?'),
('lifestyle','Which part of your culture or upbringing do you carry with pride?'),
('lifestyle','What would you do if a close friend''s success made you envious?'),
('lifestyle','How would you know that work had taken too much of your life?'),
('lifestyle','Would you lend a friend a serious amount of money, and what would it change between you?'),
('lifestyle','Which freedom matters most to you: time, money, movement, or opinion?'),
('lifestyle','Which everyday ritual would you be most upset to lose?'),
('lifestyle','Whose opinion of your life choices still matters to you?'),
('lifestyle','What do you think most people your age are getting wrong?'),
('lifestyle','Would you rather be known by many or essential to a few?'),

('curiosity','You can read one person''s thoughts for a single day. Do you do it — and whose?'),
('curiosity','You find a letter that isn''t addressed to you but is clearly about you. Do you read it?'),
('curiosity','If you could relive one year of your life without changing a thing, which year?'),
('curiosity','You''re handed a sealed envelope with the exact date of your death. What do you do with it?'),
('curiosity','Which of your opinions would get you into trouble at most dinner tables?'),
('curiosity','How far would you go in breaking the law for someone you love?'),
('curiosity','If you could spend a week as another gender, what''s the first thing you''d want to find out?'),
('curiosity','Which lie do you consider perfectly acceptable?'),
('curiosity','You can erase one memory completely. Do you use it?'),
('curiosity','If nobody could ever find out, what''s the first thing you''d allow yourself to do?'),
('curiosity','You''re offered a life with twice the happiness, but you''d forget everyone you know now. Do you take it?'),
('curiosity','What''s the most ridiculous thing you''d do for a large sum of money?'),
('curiosity','If your life came with a warning label, what would it say?'),
('curiosity','Would you want to know everything the people playing with you right now think about you?'),
('curiosity','Which rule of polite society would you abolish tomorrow?'),
('curiosity','You get one honest answer to any question about your future. What do you ask?'),
('curiosity','What do you find funny that you probably shouldn''t?'),
('curiosity','If you had to disappear and start again somewhere, who would you become?'),
('curiosity','Betraying one friend''s trust would save five strangers, and the friend would never know. Do you do it?'),
('curiosity','What would you want to try once, knowing you''d never have to admit it?');
