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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      google_play_household_entitlements: {
        Row: {
          token_hash: string
          household_id: string
          purchaser_id: string
          plan: string
          active: boolean
          superseded: boolean
          expires_at: string | null
          checked_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
      apple_household_entitlements: {
        Row: {
          original_transaction_id: string
          household_id: string
          purchaser_id: string
          plan: string
          active: boolean
          expires_at: string
          signed_at: string
          checked_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
      household_invitations: {
        Row: {
          accepted_by: string | null
          created_at: string
          email: string
          expires_at: string
          household_id: string
          id: string
          invited_by: string
          last_sent_at: string | null
          status: string
          token: string
        }
        Insert: {
          accepted_by?: string | null
          created_at?: string
          email: string
          expires_at?: string
          household_id: string
          id?: string
          invited_by: string
          last_sent_at?: string | null
          status?: string
          token?: string
        }
        Update: {
          accepted_by?: string | null
          created_at?: string
          email?: string
          expires_at?: string
          household_id?: string
          id?: string
          invited_by?: string
          last_sent_at?: string | null
          status?: string
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "household_invitations_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      household_members: {
        Row: {
          color: string | null
          display_name: string | null
          email: string | null
          email_alert_lead: string
          email_alerts_enabled: boolean
          household_id: string
          joined_at: string
          user_id: string
        }
        Insert: {
          color?: string | null
          display_name?: string | null
          email?: string | null
          email_alert_lead?: string
          email_alerts_enabled?: boolean
          household_id: string
          joined_at?: string
          user_id: string
        }
        Update: {
          color?: string | null
          display_name?: string | null
          email?: string | null
          email_alert_lead?: string
          email_alerts_enabled?: boolean
          household_id?: string
          joined_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "household_members_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      households: {
        Row: {
          created_at: string
          created_by: string
          id: string
          invite_code: string
          name: string
          plan: string
        }
        Insert: {
          created_at?: string
          created_by?: string
          id?: string
          invite_code?: string
          name: string
          plan?: string
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          invite_code?: string
          name?: string
          plan?: string
        }
        Relationships: []
      }
      items: {
        Row: {
          alerts: string[]
          brand: string | null
          brand_warranty_years: number | null
          category: string
          constructor_warranty_years: number | null
          created_at: string
          description: string | null
          extension_warranty_years: number | null
          household_id: string | null
          id: string
          name: string
          notes: string | null
          order_date: string | null
          order_number: string | null
          price: number | null
          purchase_date: string
          receipt_summary: string | null
          repair_warranty_years: number | null
          repairs: Json
          replacement_letter: Json | null
          return_notes: string | null
          return_sent_date: string | null
          return_status: string
          return_tracking: string | null
          store: string | null
          store_warranty_years: number | null
          user_id: string
          warranty_details: Json
          warranty_months: number
        }
        Insert: {
          alerts?: string[]
          brand?: string | null
          brand_warranty_years?: number | null
          category?: string
          constructor_warranty_years?: number | null
          created_at?: string
          description?: string | null
          extension_warranty_years?: number | null
          household_id?: string | null
          id?: string
          name: string
          notes?: string | null
          order_date?: string | null
          order_number?: string | null
          price?: number | null
          purchase_date: string
          receipt_summary?: string | null
          repair_warranty_years?: number | null
          repairs?: Json
          replacement_letter?: Json | null
          return_notes?: string | null
          return_sent_date?: string | null
          return_status?: string
          return_tracking?: string | null
          store?: string | null
          store_warranty_years?: number | null
          user_id?: string
          warranty_details?: Json
          warranty_months?: number
        }
        Update: {
          alerts?: string[]
          brand?: string | null
          brand_warranty_years?: number | null
          category?: string
          constructor_warranty_years?: number | null
          created_at?: string
          description?: string | null
          extension_warranty_years?: number | null
          household_id?: string | null
          id?: string
          name?: string
          notes?: string | null
          order_date?: string | null
          order_number?: string | null
          price?: number | null
          purchase_date?: string
          receipt_summary?: string | null
          repair_warranty_years?: number | null
          repairs?: Json
          replacement_letter?: Json | null
          return_notes?: string | null
          return_sent_date?: string | null
          return_status?: string
          return_tracking?: string | null
          store?: string | null
          store_warranty_years?: number | null
          user_id?: string
          warranty_details?: Json
          warranty_months?: number
        }
        Relationships: [
          {
            foreignKeyName: "items_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      maintenance_entries: {
        Row: {
          amount: number | null
          by_professional: boolean
          covered_amount: number | null
          created_at: string
          created_by: string
          description: string | null
          done_date: string | null
          frequency_months: number | null
          id: string
          item_id: string
          kind: string
          next_date: string | null
          notes: string | null
          parts: string | null
          provider: string | null
          title: string
        }
        Insert: {
          amount?: number | null
          by_professional?: boolean
          covered_amount?: number | null
          created_at?: string
          created_by?: string
          description?: string | null
          done_date?: string | null
          frequency_months?: number | null
          id?: string
          item_id: string
          kind?: string
          next_date?: string | null
          notes?: string | null
          parts?: string | null
          provider?: string | null
          title: string
        }
        Update: {
          amount?: number | null
          by_professional?: boolean
          covered_amount?: number | null
          created_at?: string
          created_by?: string
          description?: string | null
          done_date?: string | null
          frequency_months?: number | null
          id?: string
          item_id?: string
          kind?: string
          next_date?: string | null
          notes?: string | null
          parts?: string | null
          provider?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "maintenance_entries_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
        ]
      }
      member_profiles: {
        Row: {
          address: string | null
          birth_date: string | null
          email: string | null
          notes: string | null
          phone: string | null
          relation: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          address?: string | null
          birth_date?: string | null
          email?: string | null
          notes?: string | null
          phone?: string | null
          relation?: string | null
          updated_at?: string
          user_id?: string
        }
        Update: {
          address?: string | null
          birth_date?: string | null
          email?: string | null
          notes?: string | null
          phone?: string | null
          relation?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      support_requests: {
        Row: {
          category: string
          created_at: string
          email: string
          email_sent: boolean
          id: string
          message: string
          name: string
          subject: string
          user_id: string | null
        }
        Insert: {
          category: string
          created_at?: string
          email: string
          email_sent?: boolean
          id?: string
          message: string
          name: string
          subject: string
          user_id?: string | null
        }
        Update: {
          category?: string
          created_at?: string
          email?: string
          email_sent?: boolean
          id?: string
          message?: string
          name?: string
          subject?: string
          user_id?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_household_invitation: { Args: { _token: string }; Returns: string }
      can_access_item: {
        Args: { _item: string; _uid: string }
        Returns: boolean
      }
      create_household: { Args: { _name: string }; Returns: string }
      is_household_member: {
        Args: { _hid: string; _uid: string }
        Returns: boolean
      }
      get_store_checkout_state: { Args: { _household_id: string }; Returns: { unresolved_store: string | null; billing_overlap: boolean }[] }
      resolve_verified_store_checkout: {
        Args: { _household_id: string; _purchaser_id: string; _store: string; _product: string; _transaction_key: string; _purchased_at: string; _terminal: boolean; _reservation_id?: string }
        Returns: undefined
      }
      reserve_store_checkout: { Args: { _household_id: string; _store: string; _replacing: boolean; _product: string }; Returns: string | null }
      reconcile_store_checkout: { Args: { _household_id: string; _purchaser_id: string; _store: string; _product: string }; Returns: undefined }
      finish_store_checkout: { Args: { _household_id: string; _purchaser_id: string; _store: string; _reservation_id: string }; Returns: undefined }
      can_start_store_purchase: { Args: { _household_id: string; _store: string; _replacing: boolean }; Returns: boolean }
      claim_free_inventory_pdf: { Args: { _household_id: string }; Returns: boolean }
      get_household_effective_plan: { Args: { _household_id: string }; Returns: string | null }
      record_google_play_household_entitlement: {
        Args: {
          _household_id: string
          _purchaser_id: string
          _token_hash: string
          _linked_hash: string | null
          _plan: string
          _active: boolean
          _expires_at: string | null
          _checked_at: string
        }
        Returns: string
      }
      record_apple_household_entitlement: {
        Args: {
          _household_id: string
          _purchaser_id: string
          _original_transaction_id: string
          _plan: string
          _active: boolean
          _expires_at: string
          _signed_at: string
          _checked_at: string
        }
        Returns: string
      }
      join_household: { Args: { _code: string }; Returns: string }
      safe_uuid: { Args: { _t: string }; Returns: string }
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
