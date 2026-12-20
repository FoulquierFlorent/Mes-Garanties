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
      apple_household_entitlements: {
        Row: {
          active: boolean
          checked_at: string
          expires_at: string
          household_id: string
          original_transaction_id: string
          plan: string
          purchaser_id: string
          signed_at: string
        }
        ComputedFields: never
        Insert: {
          active: boolean
          checked_at: string
          expires_at: string
          household_id: string
          original_transaction_id: string
          plan: string
          purchaser_id: string
          signed_at: string
        }
        Update: {
          active?: boolean
          checked_at?: string
          expires_at?: string
          household_id?: string
          original_transaction_id?: string
          plan?: string
          purchaser_id?: string
          signed_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "apple_household_entitlements_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      free_inventory_pdf_usage: {
        Row: {
          household_id: string
          month_start: string
        }
        ComputedFields: never
        Insert: {
          household_id: string
          month_start: string
        }
        Update: {
          household_id?: string
          month_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "free_inventory_pdf_usage_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      google_play_household_entitlements: {
        Row: {
          active: boolean
          checked_at: string
          expires_at: string | null
          household_id: string
          plan: string
          purchaser_id: string
          superseded: boolean
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          active: boolean
          checked_at: string
          expires_at?: string | null
          household_id: string
          plan: string
          purchaser_id: string
          superseded?: boolean
          token_hash: string
        }
        Update: {
          active?: boolean
          checked_at?: string
          expires_at?: string | null
          household_id?: string
          plan?: string
          purchaser_id?: string
          superseded?: boolean
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "google_play_household_entitlements_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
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
        ComputedFields: never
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
        ComputedFields: never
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
          apple_effective_plan: string | null
        }
        ComputedFields: "apple_effective_plan"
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
          repairs: NonNullable<Json>
          replacement_letter: Json | null
          return_notes: string | null
          return_sent_date: string | null
          return_status: string
          return_tracking: string | null
          store: string | null
          store_warranty_years: number | null
          user_id: string
          warranty_details: NonNullable<Json>
          warranty_months: number
        }
        ComputedFields: never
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
          repairs?: NonNullable<Json>
          replacement_letter?: Json | null
          return_notes?: string | null
          return_sent_date?: string | null
          return_status?: string
          return_tracking?: string | null
          store?: string | null
          store_warranty_years?: number | null
          user_id?: string
          warranty_details?: NonNullable<Json>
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
          repairs?: NonNullable<Json>
          replacement_letter?: Json | null
          return_notes?: string | null
          return_sent_date?: string | null
          return_status?: string
          return_tracking?: string | null
          store?: string | null
          store_warranty_years?: number | null
          user_id?: string
          warranty_details?: NonNullable<Json>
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
        ComputedFields: never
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
        ComputedFields: never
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
      store_checkout_reservations: {
        Row: {
          had_unresolved_retry: boolean
          household_id: string
          opened_at: string
          product: string
          purchaser_id: string
          reservation_id: string
          reserved_until: string
          resolved_at: string | null
          store: string
        }
        ComputedFields: never
        Insert: {
          had_unresolved_retry?: boolean
          household_id: string
          opened_at: string
          product: string
          purchaser_id: string
          reservation_id: string
          reserved_until: string
          resolved_at?: string | null
          store: string
        }
        Update: {
          had_unresolved_retry?: boolean
          household_id?: string
          opened_at?: string
          product?: string
          purchaser_id?: string
          reservation_id?: string
          reserved_until?: string
          resolved_at?: string | null
          store?: string
        }
        Relationships: [
          {
            foreignKeyName: "store_checkout_reservations_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: true
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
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
        ComputedFields: never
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
      accept_household_invitation_private: {
        Args: { _token: string }
        Returns: string
      }
      apple_effective_plan: {
        Args: {
          _household: Omit<
            Database["public"]["Tables"]["households"]["Row"],
            Database["public"]["Tables"]["households"]["ComputedFields"]
          >
        }
        Returns: string
      }
      can_access_item: {
        Args: { _item: string; _uid: string }
        Returns: boolean
      }
      can_start_store_purchase: {
        Args: { _household_id: string; _replacing: boolean; _store: string }
        Returns: boolean
      }
      claim_free_inventory_pdf: {
        Args: { _household_id: string }
        Returns: boolean
      }
      complete_maintenance_visit: {
        Args: {
          _covered: number
          _description: string
          _done: string
          _due: string
          _frequency: number
          _id: string
          _next: string
          _notes: string
          _paid: number
          _parts: string
          _professional: boolean
          _provider: string
        }
        Returns: string
      }
      create_household: { Args: { _name: string }; Returns: string }
      finish_store_checkout: {
        Args: {
          _household_id: string
          _purchaser_id: string
          _reservation_id: string
          _store: string
        }
        Returns: undefined
      }
      get_household_effective_plan: {
        Args: { _household_id: string }
        Returns: string
      }
      get_store_checkout_state: {
        Args: { _household_id: string }
        Returns: {
          billing_overlap: boolean
          unresolved_store: string
        }[]
      }
      is_household_member: {
        Args: { _hid: string; _uid: string }
        Returns: boolean
      }
      join_household: { Args: { _code: string }; Returns: string }
      join_household_private: { Args: { _code: string }; Returns: string }
      reconcile_store_checkout: {
        Args: {
          _household_id: string
          _product: string
          _purchaser_id: string
          _store: string
        }
        Returns: undefined
      }
      record_apple_household_entitlement: {
        Args: {
          _active: boolean
          _checked_at: string
          _expires_at: string
          _household_id: string
          _original_transaction_id: string
          _plan: string
          _purchaser_id: string
          _signed_at: string
        }
        Returns: string
      }
      record_google_play_household_entitlement: {
        Args: {
          _active: boolean
          _checked_at: string
          _expires_at: string
          _household_id: string
          _linked_hash: string
          _plan: string
          _purchaser_id: string
          _token_hash: string
        }
        Returns: string
      }
      reserve_store_checkout: {
        Args: {
          _household_id: string
          _product: string
          _replacing: boolean
          _store: string
        }
        Returns: string
      }
      resolve_verified_store_checkout: {
        Args: {
          _household_id: string
          _product: string
          _purchased_at: string
          _purchaser_id: string
          _reservation_id?: string
          _store: string
          _terminal: boolean
          _transaction_key: string
        }
        Returns: undefined
      }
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
