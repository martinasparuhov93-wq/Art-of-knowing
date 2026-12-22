export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.2"
  }
  public: {
    Tables: {
      cards: {
        Row: {
          id: number
          internal_category: string
          is_active: boolean
          question: string
        }
        ComputedFields: never
        Insert: {
          id?: never
          internal_category: string
          is_active?: boolean
          question: string
        }
        Update: {
          id?: never
          internal_category?: string
          is_active?: boolean
          question?: string
        }
        Relationships: []
      }
      game_rooms: {
        Row: {
          answerer_player_id: string | null
          communication_mode: string | null
          created_at: string
          current_card_id: number | null
          current_player_id: string | null
          expires_at: string
          host_player_id: string | null
          id: string
          max_players: number
          phase: string
          room_code: string
          status: string
          turn_number: number
        }
        ComputedFields: never
        Insert: {
          answerer_player_id?: string | null
          communication_mode?: string | null
          created_at?: string
          current_card_id?: number | null
          current_player_id?: string | null
          expires_at?: string
          host_player_id?: string | null
          id?: string
          max_players?: number
          phase?: string
          room_code: string
          status?: string
          turn_number?: number
        }
        Update: {
          answerer_player_id?: string | null
          communication_mode?: string | null
          created_at?: string
          current_card_id?: number | null
          current_player_id?: string | null
          expires_at?: string
          host_player_id?: string | null
          id?: string
          max_players?: number
          phase?: string
          room_code?: string
          status?: string
          turn_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "game_rooms_answerer_fk"
            columns: ["answerer_player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_rooms_current_card_id_fkey"
            columns: ["current_card_id"]
            isOneToOne: false
            referencedRelation: "cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_rooms_current_fk"
            columns: ["current_player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_rooms_host_fk"
            columns: ["host_player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      players: {
        Row: {
          connection_status: string
          display_name: string
          id: string
          joined_at: string
          last_seen_at: string
          room_id: string
          seat: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          connection_status?: string
          display_name: string
          id?: string
          joined_at?: string
          last_seen_at?: string
          room_id: string
          seat: number
          user_id: string
        }
        Update: {
          connection_status?: string
          display_name?: string
          id?: string
          joined_at?: string
          last_seen_at?: string
          room_id?: string
          seat?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "players_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "game_rooms"
            referencedColumns: ["id"]
          },
        ]
      }
      used_cards: {
        Row: {
          card_id: number
          id: string
          room_id: string
          used_at: string
        }
        ComputedFields: never
        Insert: {
          card_id: number
          id?: string
          room_id: string
          used_at?: string
        }
        Update: {
          card_id?: number
          id?: string
          room_id?: string
          used_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "used_cards_card_id_fkey"
            columns: ["card_id"]
            isOneToOne: false
            referencedRelation: "cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "used_cards_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "game_rooms"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      _is_absent: { Args: { p_player: string }; Returns: boolean }
      _lock_room: {
        Args: { p_room: string }
        Returns: {
          answerer_player_id: string | null
          communication_mode: string | null
          created_at: string
          current_card_id: number | null
          current_player_id: string | null
          expires_at: string
          host_player_id: string | null
          id: string
          max_players: number
          phase: string
          room_code: string
          status: string
          turn_number: number
        }
        SetofOptions: {
          from: "*"
          to: "game_rooms"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      _me: { Args: { p_room: string }; Returns: string }
      _next_player: {
        Args: { p_after: string; p_room: string }
        Returns: string
      }
      begin_play: { Args: { p_room: string }; Returns: undefined }
      claim_host: { Args: { p_room: string }; Returns: undefined }
      complete_answer: { Args: { p_room: string }; Returns: undefined }
      complete_prediction: { Args: { p_room: string }; Returns: undefined }
      create_room: { Args: { p_max: number; p_name: string }; Returns: string }
      draw_card: { Args: { p_room: string }; Returns: undefined }
      end_session: { Args: { p_room: string }; Returns: undefined }
      heartbeat: { Args: { p_room: string }; Returns: undefined }
      join_room: { Args: { p_code: string; p_name: string }; Returns: string }
      leave_room: { Args: { p_room: string }; Returns: undefined }
      my_room_ids: { Args: Record<PropertyKey, never>; Returns: string[] }
      next_turn: { Args: { p_room: string }; Returns: undefined }
      recover_turn: { Args: { p_room: string }; Returns: undefined }
      return_to_lobby: { Args: { p_room: string }; Returns: undefined }
      select_answerer: {
        Args: { p_player: string; p_room: string }
        Returns: undefined
      }
      set_communication_mode: {
        Args: { p_mode: string; p_room: string }
        Returns: undefined
      }
      start_game: { Args: { p_room: string }; Returns: undefined }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
