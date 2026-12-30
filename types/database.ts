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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      delivery_settings: {
        Row: {
          delivery_fee: number
          free_delivery_from: number | null
          id: number
          is_delivery_enabled: boolean
          kitchen_closes: string
          kitchen_opens: string
          min_order_amount: number
          zones: Json | null
        }
        Insert: {
          delivery_fee?: number
          free_delivery_from?: number | null
          id?: number
          is_delivery_enabled?: boolean
          kitchen_closes?: string
          kitchen_opens?: string
          min_order_amount?: number
          zones?: Json | null
        }
        Update: {
          delivery_fee?: number
          free_delivery_from?: number | null
          id?: number
          is_delivery_enabled?: boolean
          kitchen_closes?: string
          kitchen_opens?: string
          min_order_amount?: number
          zones?: Json | null
        }
        Relationships: []
      }
      favorites: {
        Row: {
          menu_item_id: string
          profile_id: string
        }
        Insert: {
          menu_item_id: string
          profile_id: string
        }
        Update: {
          menu_item_id?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "favorites_menu_item_id_fkey"
            columns: ["menu_item_id"]
            isOneToOne: false
            referencedRelation: "menu_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "favorites_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      menu_items: {
        Row: {
          available_for_delivery: boolean
          category: string
          created_at: string
          description: string | null
          id: string
          image_url: string | null
          iiko_in_menu: boolean
          iiko_key: string | null
          iiko_measure_unit: string | null
          iiko_menu_item_id: string | null
          iiko_modifiers: Json | null
          iiko_product_id: string | null
          iiko_size_id: string | null
          iiko_sku: string | null
          iiko_stock_balance: number | null
          iiko_stoplist_synced_at: string | null
          iiko_stopped: boolean
          iiko_synced_at: string | null
          iiko_weight: number | null
          site_hidden: boolean
          source: string
          is_active: boolean
          name: string
          price: number
          sort_order: number | null
        }
        Insert: {
          available_for_delivery?: boolean
          category: string
          created_at?: string
          description?: string | null
          id?: string
          image_url?: string | null
          iiko_in_menu?: boolean
          iiko_key?: string | null
          iiko_measure_unit?: string | null
          iiko_menu_item_id?: string | null
          iiko_modifiers?: Json | null
          iiko_product_id?: string | null
          iiko_size_id?: string | null
          iiko_sku?: string | null
          iiko_stock_balance?: number | null
          iiko_stoplist_synced_at?: string | null
          iiko_stopped?: boolean
          iiko_synced_at?: string | null
          iiko_weight?: number | null
          site_hidden?: boolean
          source?: string
          is_active?: boolean
          name: string
          price: number
          sort_order?: number | null
        }
        Update: {
          available_for_delivery?: boolean
          category?: string
          created_at?: string
          description?: string | null
          id?: string
          image_url?: string | null
          iiko_in_menu?: boolean
          iiko_key?: string | null
          iiko_measure_unit?: string | null
          iiko_menu_item_id?: string | null
          iiko_modifiers?: Json | null
          iiko_product_id?: string | null
          iiko_size_id?: string | null
          iiko_sku?: string | null
          iiko_stock_balance?: number | null
          iiko_stoplist_synced_at?: string | null
          iiko_stopped?: boolean
          iiko_synced_at?: string | null
          iiko_weight?: number | null
          site_hidden?: boolean
          source?: string
          is_active?: boolean
          name?: string
          price?: number
          sort_order?: number | null
        }
        Relationships: []
      }
      menu_categories: {
        Row: {
          created_at: string
          id: string
          iiko_group_id: string
          is_in_menu: boolean
          name: string
          sort_order: number
          synced_at: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          iiko_group_id: string
          is_in_menu?: boolean
          name: string
          sort_order?: number
          synced_at?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          iiko_group_id?: string
          is_in_menu?: boolean
          name?: string
          sort_order?: number
          synced_at?: string | null
        }
        Relationships: []
      }
      menu_item_categories: {
        Row: {
          category_id: string
          menu_item_id: string
          sort_order: number
        }
        Insert: {
          category_id: string
          menu_item_id: string
          sort_order?: number
        }
        Update: {
          category_id?: string
          menu_item_id?: string
          sort_order?: number
        }
        Relationships: []
      }
      menu_sync_runs: {
        Row: {
          added: number | null
          categories: number | null
          details: Json | null
          error: string | null
          finished_at: string | null
          hidden: number | null
          id: string
          items_total: number | null
          kind: string
          restored: number | null
          started_at: string
          started_by: string | null
          status: string
          stopped: number | null
          trigger: string
          updated: number | null
        }
        Insert: {
          added?: number | null
          categories?: number | null
          details?: Json | null
          error?: string | null
          finished_at?: string | null
          hidden?: number | null
          id?: string
          items_total?: number | null
          kind: string
          restored?: number | null
          started_at?: string
          started_by?: string | null
          status?: string
          stopped?: number | null
          trigger?: string
          updated?: number | null
        }
        Update: {
          added?: number | null
          categories?: number | null
          details?: Json | null
          error?: string | null
          finished_at?: string | null
          hidden?: number | null
          id?: string
          items_total?: number | null
          kind?: string
          restored?: number | null
          started_at?: string
          started_by?: string | null
          status?: string
          stopped?: number | null
          trigger?: string
          updated?: number | null
        }
        Relationships: []
      }
      order_items: {
        Row: {
          created_at: string
          id: string
          menu_item_id: string | null
          name: string
          order_id: string
          quantity: number
          subtotal: number
          unit_price: number
        }
        Insert: {
          created_at?: string
          id?: string
          menu_item_id?: string | null
          name: string
          order_id: string
          quantity: number
          subtotal: number
          unit_price: number
        }
        Update: {
          created_at?: string
          id?: string
          menu_item_id?: string | null
          name?: string
          order_id?: string
          quantity?: number
          subtotal?: number
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_items_menu_item_id_fkey"
            columns: ["menu_item_id"]
            isOneToOne: false
            referencedRelation: "menu_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_revisions: {
        Row: {
          changed_by: string | null
          created_at: string
          customer_confirmed: boolean
          id: string
          new_comment: string | null
          new_items: Json
          new_total: number
          old_comment: string | null
          old_items: Json
          old_total: number
          order_id: string
          reason_code: string
          reason_note: string | null
        }
        Insert: {
          changed_by?: string | null
          created_at?: string
          customer_confirmed: boolean
          id?: string
          new_comment?: string | null
          new_items: Json
          new_total: number
          old_comment?: string | null
          old_items: Json
          old_total: number
          order_id: string
          reason_code: string
          reason_note?: string | null
        }
        Update: {
          changed_by?: string | null
          created_at?: string
          customer_confirmed?: boolean
          id?: string
          new_comment?: string | null
          new_items?: Json
          new_total?: number
          old_comment?: string | null
          old_items?: Json
          old_total?: number
          order_id?: string
          reason_code?: string
          reason_note?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "order_revisions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_revisions_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          comment: string | null
          consent_at: string
          created_at: string
          delivery_address: string
          delivery_fee: number
          guest_email: string | null
          guest_name: string
          guest_phone: string
          id: string
          order_number: number
          order_status: string
          paid_amount: number | null
          paid_at: string | null
          payment_method: string
          payment_status: string
          pending_balance_amount: number
          refunded_amount: number
          payment_method_choice: string | null
          profile_id: string | null
          provider_payment_id: string | null
          total_amount: number
        }
        Insert: {
          comment?: string | null
          consent_at?: string
          created_at?: string
          delivery_address: string
          delivery_fee?: number
          guest_email?: string | null
          guest_name: string
          guest_phone: string
          id?: string
          order_number?: number
          order_status?: string
          paid_amount?: number | null
          paid_at?: string | null
          payment_method?: string
          payment_status?: string
          pending_balance_amount?: number
          refunded_amount?: number
          payment_method_choice?: string | null
          profile_id?: string | null
          provider_payment_id?: string | null
          total_amount: number
        }
        Update: {
          comment?: string | null
          consent_at?: string
          created_at?: string
          delivery_address?: string
          delivery_fee?: number
          guest_email?: string | null
          guest_name?: string
          guest_phone?: string
          id?: string
          order_number?: number
          order_status?: string
          paid_amount?: number | null
          paid_at?: string | null
          payment_method?: string
          payment_status?: string
          pending_balance_amount?: number
          refunded_amount?: number
          payment_method_choice?: string | null
          profile_id?: string | null
          provider_payment_id?: string | null
          total_amount?: number
        }
        Relationships: [
          {
            foreignKeyName: "orders_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          phone: string | null
          role: string
        }
        Insert: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
          phone?: string | null
          role?: string
        }
        Update: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          phone?: string | null
          role?: string
        }
        Relationships: []
      }
      promotions: {
        Row: {
          created_at: string
          description: string | null
          discount_percent: number | null
          ends_at: string | null
          id: string
          image_url: string | null
          is_active: boolean
          starts_at: string | null
          title: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          discount_percent?: number | null
          ends_at?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean
          starts_at?: string | null
          title: string
        }
        Update: {
          created_at?: string
          description?: string | null
          discount_percent?: number | null
          ends_at?: string | null
          id?: string
          image_url?: string | null
          is_active?: boolean
          starts_at?: string | null
          title?: string
        }
        Relationships: []
      }
      reservations: {
        Row: {
          comment: string | null
          consent_at: string
          created_at: string
          guest_email: string | null
          guest_name: string
          guest_phone: string
          id: string
          party_size: number
          profile_id: string | null
          reserved_at: string
          status: string
        }
        Insert: {
          comment?: string | null
          consent_at?: string
          created_at?: string
          guest_email?: string | null
          guest_name: string
          guest_phone: string
          id?: string
          party_size: number
          profile_id?: string | null
          reserved_at: string
          status?: string
        }
        Update: {
          comment?: string | null
          consent_at?: string
          created_at?: string
          guest_email?: string | null
          guest_name?: string
          guest_phone?: string
          id?: string
          party_size?: number
          profile_id?: string | null
          reserved_at?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "reservations_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      apply_iiko_menu: {
        Args: {
          p_run_id: string
          p_payload: Json
          p_stopped?: Json | null
          p_force?: boolean
        }
        Returns: Json
      }
      apply_iiko_stoplist: {
        Args: { p_run_id: string; p_stopped: Json }
        Returns: Json
      }
      finish_menu_sync: {
        Args: {
          p_run_id: string
          p_status: string
          p_error?: string | null
          p_details?: Json | null
        }
        Returns: undefined
      }
      get_public_menu: {
        Args: Record<string, never>
        Returns: Json
      }
      start_menu_sync: {
        Args: {
          p_kind: string
          p_trigger?: string
          p_started_by?: string | null
        }
        Returns: string | null
      }
      admin_update_order_items: {
        Args: {
          p_order_id: string
          p_items: Json
          p_reason_code: string
          p_customer_confirmed: boolean
          p_comment: string | null
          p_reason_note?: string | null
        }
        Returns: Json
      }
      cancel_own_order: {
        Args: { p_order_id: string }
        Returns: Json
      }
      create_order: {
        Args: {
          p_items: Json
          p_guest_name: string
          p_guest_phone: string
          p_guest_email: string | null
          p_delivery_address: string
          p_comment?: string | null
        }
        Returns: Json
      }
      is_admin: { Args: never; Returns: boolean }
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
