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
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      beams: {
        Row: {
          beam_date: string
          beam_number: string
          created_at: string
          current_meter: number
          details: NonNullable<Json>
          godown: string | null
          id: string
          initial_meter: number
          machine_number: string | null
          net_weight: number
          owner_id: string
          status: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          beam_date: string
          beam_number: string
          created_at?: string
          current_meter?: number
          details?: NonNullable<Json>
          godown?: string | null
          id: string
          initial_meter?: number
          machine_number?: string | null
          net_weight?: number
          owner_id: string
          status?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          beam_date?: string
          beam_number?: string
          created_at?: string
          current_meter?: number
          details?: NonNullable<Json>
          godown?: string | null
          id?: string
          initial_meter?: number
          machine_number?: string | null
          net_weight?: number
          owner_id?: string
          status?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "beams_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      ledger_entries: {
        Row: {
          account_code: string
          account_group: string
          account_name: string
          created_at: string
          credit: number
          debit: number
          entry_date: string
          id: string
          narration: string | null
          owner_id: string
          party_id: string | null
          reconciled: boolean
          voucher_id: string | null
          voucher_number: string
          voucher_type: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          account_code: string
          account_group: string
          account_name: string
          created_at?: string
          credit?: number
          debit?: number
          entry_date: string
          id: string
          narration?: string | null
          owner_id: string
          party_id?: string | null
          reconciled?: boolean
          voucher_id?: string | null
          voucher_number: string
          voucher_type: string
          workspace_id: string
        }
        Update: {
          account_code?: string
          account_group?: string
          account_name?: string
          created_at?: string
          credit?: number
          debit?: number
          entry_date?: string
          id?: string
          narration?: string | null
          owner_id?: string
          party_id?: string | null
          reconciled?: boolean
          voucher_id?: string | null
          voucher_number?: string
          voucher_type?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ledger_entries_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      masters: {
        Row: {
          active: boolean
          code: string
          created_at: string
          details: NonNullable<Json>
          id: string
          master_type: string
          name: string
          owner_id: string
          sub_type: string | null
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          details?: NonNullable<Json>
          id: string
          master_type: string
          name: string
          owner_id: string
          sub_type?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          master_type?: string
          name?: string
          owner_id?: string
          sub_type?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "masters_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      operations: {
        Row: {
          created_at: string
          details: NonNullable<Json>
          id: string
          op_date: string
          op_type: string
          owner_id: string
          ref_number: string
          status: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          details?: NonNullable<Json>
          id: string
          op_date: string
          op_type: string
          owner_id: string
          ref_number?: string
          status?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          op_date?: string
          op_type?: string
          owner_id?: string
          ref_number?: string
          status?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "operations_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          display_name: string
          email: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string
          email?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string
          email?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      staff_members: {
        Row: {
          active: boolean
          created_at: string
          created_by: string
          department: string
          display_name: string
          email: string
          role: string
          uid: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          created_by: string
          department?: string
          display_name: string
          email: string
          role: string
          uid: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string
          department?: string
          display_name?: string
          email?: string
          role?: string
          uid?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_members_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_ledger: {
        Row: {
          category: string
          created_at: string
          details: NonNullable<Json>
          entry_date: string
          godown: string
          id: string
          item_id: string
          item_name: string
          owner_id: string
          rate: number
          stock_in: number
          stock_out: number
          value: number
          voucher_id: string | null
          voucher_number: string
          voucher_type: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          category?: string
          created_at?: string
          details?: NonNullable<Json>
          entry_date: string
          godown?: string
          id: string
          item_id?: string
          item_name: string
          owner_id: string
          rate?: number
          stock_in?: number
          stock_out?: number
          value?: number
          voucher_id?: string | null
          voucher_number: string
          voucher_type: string
          workspace_id: string
        }
        Update: {
          category?: string
          created_at?: string
          details?: NonNullable<Json>
          entry_date?: string
          godown?: string
          id?: string
          item_id?: string
          item_name?: string
          owner_id?: string
          rate?: number
          stock_in?: number
          stock_out?: number
          value?: number
          voucher_id?: string | null
          voucher_number?: string
          voucher_type?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_ledger_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      takas: {
        Row: {
          average_wet: number
          beam_number: string | null
          created_at: string
          details: NonNullable<Json>
          godown: string | null
          id: string
          machine_number: string | null
          meter: number
          net_weight: number
          owner_id: string
          quality: string | null
          status: string
          taka_date: string
          taka_number: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          average_wet?: number
          beam_number?: string | null
          created_at?: string
          details?: NonNullable<Json>
          godown?: string | null
          id: string
          machine_number?: string | null
          meter?: number
          net_weight?: number
          owner_id: string
          quality?: string | null
          status?: string
          taka_date: string
          taka_number: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          average_wet?: number
          beam_number?: string | null
          created_at?: string
          details?: NonNullable<Json>
          godown?: string | null
          id?: string
          machine_number?: string | null
          meter?: number
          net_weight?: number
          owner_id?: string
          quality?: string | null
          status?: string
          taka_date?: string
          taka_number?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "takas_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      vouchers: {
        Row: {
          balance_amount: number
          created_at: string
          details: NonNullable<Json>
          grand_total: number
          id: string
          owner_id: string
          paid_amount: number
          party_id: string | null
          party_name: string | null
          status: string
          updated_at: string
          voucher_date: string
          voucher_number: string
          voucher_type: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          balance_amount?: number
          created_at?: string
          details?: NonNullable<Json>
          grand_total?: number
          id: string
          owner_id: string
          paid_amount?: number
          party_id?: string | null
          party_name?: string | null
          status?: string
          updated_at?: string
          voucher_date: string
          voucher_number: string
          voucher_type: string
          workspace_id: string
        }
        Update: {
          balance_amount?: number
          created_at?: string
          details?: NonNullable<Json>
          grand_total?: number
          id?: string
          owner_id?: string
          paid_amount?: number
          party_id?: string | null
          party_name?: string | null
          status?: string
          updated_at?: string
          voucher_date?: string
          voucher_number?: string
          voucher_type?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vouchers_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspaces: {
        Row: {
          address: string
          allow_negative_stock: boolean
          bank_account_no: string
          bank_ifsc: string
          bank_name: string
          company_name: string
          created_at: string
          email: string
          financial_year: string
          gstin: string
          id: string
          invoice_terms: string
          owner_id: string
          phone: string
          state: string
          state_code: string
          stock_valuation_method: string
          taka_avg_weight_basis: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string
          allow_negative_stock?: boolean
          bank_account_no?: string
          bank_ifsc?: string
          bank_name?: string
          company_name?: string
          created_at?: string
          email?: string
          financial_year?: string
          gstin?: string
          id: string
          invoice_terms?: string
          owner_id: string
          phone?: string
          state?: string
          state_code?: string
          stock_valuation_method?: string
          taka_avg_weight_basis?: string
          updated_at?: string
        }
        Update: {
          address?: string
          allow_negative_stock?: boolean
          bank_account_no?: string
          bank_ifsc?: string
          bank_name?: string
          company_name?: string
          created_at?: string
          email?: string
          financial_year?: string
          gstin?: string
          id?: string
          invoice_terms?: string
          owner_id?: string
          phone?: string
          state?: string
          state_code?: string
          stock_valuation_method?: string
          taka_avg_weight_basis?: string
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      has_workspace_access: { Args: { target_ws: string }; Returns: boolean }
      has_workspace_delete_access: {
        Args: { target_ws: string }
        Returns: boolean
      }
      has_workspace_write_access: {
        Args: { target_ws: string }
        Returns: boolean
      }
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
