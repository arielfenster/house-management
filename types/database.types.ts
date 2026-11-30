
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "file_groups": {
                  Row: {
                    "created_at": string,"household_id": string,"id": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"household_id": string,"id"?: string,"name": string
                  }
                  Update: {
                    "created_at"?: string,"household_id"?: string,"id"?: string,"name"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "file_groups_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    }
                  ]
                },"files": {
                  Row: {
                    "created_at": string,"description": string,"group_id": string | null,"household_id": string,"id": string,"mime_type": string,"original_name": string,"size_bytes": number,"storage_path": string,"uploaded_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description"?: string,"group_id"?: string | null,"household_id": string,"id"?: string,"mime_type": string,"original_name": string,"size_bytes": number,"storage_path": string,"uploaded_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"description"?: string,"group_id"?: string | null,"household_id"?: string,"id"?: string,"mime_type"?: string,"original_name"?: string,"size_bytes"?: number,"storage_path"?: string,"uploaded_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "files_group_id_household_id_fkey"
      columns: ["group_id","household_id"]
isOneToOne: false
      referencedRelation: "file_groups"
      referencedColumns: ["id","household_id"]
    },{
      foreignKeyName: "files_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    }
                  ]
                },"gift_cards": {
                  Row: {
                    "access_type": string,"attachment_mime": string | null,"attachment_name": string | null,"attachment_path": string | null,"attachment_size": number | null,"balance_updated_at": string | null,"code_secret": string | null,"created_at": string,"created_by": string | null,"currency": string,"current_balance": number | null,"expires_on": string | null,"household_id": string,"id": string,"instructions": string | null,"merchant": string,"name": string | null,"pin_secret": string | null,"updated_at": string,"website_url": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "access_type": string,"attachment_mime"?: string | null,"attachment_name"?: string | null,"attachment_path"?: string | null,"attachment_size"?: number | null,"balance_updated_at"?: string | null,"code_secret"?: string | null,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"current_balance"?: number | null,"expires_on"?: string | null,"household_id": string,"id"?: string,"instructions"?: string | null,"merchant": string,"name"?: string | null,"pin_secret"?: string | null,"updated_at"?: string,"website_url"?: string | null
                  }
                  Update: {
                    "access_type"?: string,"attachment_mime"?: string | null,"attachment_name"?: string | null,"attachment_path"?: string | null,"attachment_size"?: number | null,"balance_updated_at"?: string | null,"code_secret"?: string | null,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"current_balance"?: number | null,"expires_on"?: string | null,"household_id"?: string,"id"?: string,"instructions"?: string | null,"merchant"?: string,"name"?: string | null,"pin_secret"?: string | null,"updated_at"?: string,"website_url"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "gift_cards_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    }
                  ]
                },"household_members": {
                  Row: {
                    "household_id": string,"joined_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "household_id": string,"joined_at"?: string,"user_id": string
                  }
                  Update: {
                    "household_id"?: string,"joined_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "household_members_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    }
                  ]
                },"households": {
                  Row: {
                    "created_at": string,"id": string,"invite_code": string,"name": string,"timezone": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"invite_code"?: string,"name": string,"timezone"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"invite_code"?: string,"name"?: string,"timezone"?: string
                  }
                  Relationships: [
                    
                  ]
                },"notes": {
                  Row: {
                    "content": string,"created_at": string,"created_by": string,"household_id": string,"id": string,"title": string,"updated_at": string,"visibility": string
                  }
                  ComputedFields: never
                  Insert: {
                    "content"?: string,"created_at"?: string,"created_by"?: string,"household_id": string,"id"?: string,"title"?: string,"updated_at"?: string,"visibility"?: string
                  }
                  Update: {
                    "content"?: string,"created_at"?: string,"created_by"?: string,"household_id"?: string,"id"?: string,"title"?: string,"updated_at"?: string,"visibility"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notes_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "display_name": string,"id": string,"notifications_enabled": boolean,"overdue_reminders_enabled": boolean,"reminder_days_before": number,"reminder_hour": number
                  }
                  ComputedFields: never
                  Insert: {
                    "display_name": string,"id": string,"notifications_enabled"?: boolean,"overdue_reminders_enabled"?: boolean,"reminder_days_before"?: number,"reminder_hour"?: number
                  }
                  Update: {
                    "display_name"?: string,"id"?: string,"notifications_enabled"?: boolean,"overdue_reminders_enabled"?: boolean,"reminder_days_before"?: number,"reminder_hour"?: number
                  }
                  Relationships: [
                    
                  ]
                },"push_subscriptions": {
                  Row: {
                    "auth": string,"created_at": string,"endpoint": string,"id": string,"last_error_at": string | null,"p256dh": string,"user_agent": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auth": string,"created_at"?: string,"endpoint": string,"id"?: string,"last_error_at"?: string | null,"p256dh": string,"user_agent"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "auth"?: string,"created_at"?: string,"endpoint"?: string,"id"?: string,"last_error_at"?: string | null,"p256dh"?: string,"user_agent"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"reminder_log": {
                  Row: {
                    "due_date": string,"error": string | null,"kind": string,"remind_on": string,"sent_at": string,"status": string,"task_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "due_date": string,"error"?: string | null,"kind"?: string,"remind_on": string,"sent_at"?: string,"status"?: string,"task_id": string,"user_id": string
                  }
                  Update: {
                    "due_date"?: string,"error"?: string | null,"kind"?: string,"remind_on"?: string,"sent_at"?: string,"status"?: string,"task_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reminder_log_task_id_fkey"
      columns: ["task_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id"]
    }
                  ]
                },"rooms": {
                  Row: {
                    "created_at": string,"household_id": string,"id": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"household_id": string,"id"?: string,"name": string
                  }
                  Update: {
                    "created_at"?: string,"household_id"?: string,"id"?: string,"name"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "rooms_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    }
                  ]
                },"shopping_items": {
                  Row: {
                    "checked": boolean,"created_at": string,"household_id": string,"id": string,"list_id": string,"name": string,"position": number,"section_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "checked"?: boolean,"created_at"?: string,"household_id": string,"id"?: string,"list_id": string,"name": string,"position": number,"section_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "checked"?: boolean,"created_at"?: string,"household_id"?: string,"id"?: string,"list_id"?: string,"name"?: string,"position"?: number,"section_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "shopping_items_list_id_household_id_fkey"
      columns: ["list_id","household_id"]
isOneToOne: false
      referencedRelation: "shopping_lists"
      referencedColumns: ["id","household_id"]
    },{
      foreignKeyName: "shopping_items_section_id_list_id_fkey"
      columns: ["section_id","list_id"]
isOneToOne: false
      referencedRelation: "shopping_sections"
      referencedColumns: ["id","list_id"]
    }
                  ]
                },"shopping_lists": {
                  Row: {
                    "created_at": string,"household_id": string,"id": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"household_id": string,"id"?: string,"name"?: string
                  }
                  Update: {
                    "created_at"?: string,"household_id"?: string,"id"?: string,"name"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "shopping_lists_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    }
                  ]
                },"shopping_sections": {
                  Row: {
                    "created_at": string,"household_id": string,"id": string,"list_id": string,"name": string,"position": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"household_id": string,"id"?: string,"list_id": string,"name": string,"position": number
                  }
                  Update: {
                    "created_at"?: string,"household_id"?: string,"id"?: string,"list_id"?: string,"name"?: string,"position"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "shopping_sections_list_id_household_id_fkey"
      columns: ["list_id","household_id"]
isOneToOne: false
      referencedRelation: "shopping_lists"
      referencedColumns: ["id","household_id"]
    }
                  ]
                },"task_categories": {
                  Row: {
                    "created_at": string,"household_id": string,"id": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"household_id": string,"id"?: string,"name": string
                  }
                  Update: {
                    "created_at"?: string,"household_id"?: string,"id"?: string,"name"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "task_categories_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    }
                  ]
                },"task_completions": {
                  Row: {
                    "completed_at": string,"completed_by": string | null,"due_date_at_completion": string | null,"household_id": string,"id": string,"task_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "completed_at"?: string,"completed_by"?: string | null,"due_date_at_completion"?: string | null,"household_id": string,"id"?: string,"task_id": string
                  }
                  Update: {
                    "completed_at"?: string,"completed_by"?: string | null,"due_date_at_completion"?: string | null,"household_id"?: string,"id"?: string,"task_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "task_completions_task_id_household_id_fkey"
      columns: ["task_id","household_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id","household_id"]
    }
                  ]
                },"tasks": {
                  Row: {
                    "assigned_to": string | null,"category_id": string | null,"completed_at": string | null,"created_at": string,"created_by": string | null,"description": string | null,"due_date": string | null,"due_time": string | null,"household_id": string,"id": string,"kind": string,"last_completed_at": string | null,"recurrence_interval": number | null,"recurrence_unit": string | null,"remind_days_before": number | null,"remind_hours_before": number | null,"room_id": string | null,"title": string,"updated_at": string,"visibility": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_to"?: string | null,"category_id"?: string | null,"completed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"due_date"?: string | null,"due_time"?: string | null,"household_id": string,"id"?: string,"kind": string,"last_completed_at"?: string | null,"recurrence_interval"?: number | null,"recurrence_unit"?: string | null,"remind_days_before"?: number | null,"remind_hours_before"?: number | null,"room_id"?: string | null,"title": string,"updated_at"?: string,"visibility"?: string
                  }
                  Update: {
                    "assigned_to"?: string | null,"category_id"?: string | null,"completed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"due_date"?: string | null,"due_time"?: string | null,"household_id"?: string,"id"?: string,"kind"?: string,"last_completed_at"?: string | null,"recurrence_interval"?: number | null,"recurrence_unit"?: string | null,"remind_days_before"?: number | null,"remind_hours_before"?: number | null,"room_id"?: string | null,"title"?: string,"updated_at"?: string,"visibility"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tasks_category_id_household_id_fkey"
      columns: ["category_id","household_id"]
isOneToOne: false
      referencedRelation: "task_categories"
      referencedColumns: ["id","household_id"]
    },{
      foreignKeyName: "tasks_household_id_fkey"
      columns: ["household_id"]
isOneToOne: false
      referencedRelation: "households"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tasks_room_id_household_id_fkey"
      columns: ["room_id","household_id"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["id","household_id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "complete_task":
{ Args: { "p_expected_due_date"?: string,"p_next_due_date"?: string,"p_task_id": string }; Returns: {
              "completed_at": string,"completion_id": string,"due_date": string,"last_completed_at": string
            }[]
                           },
"create_household":
{ Args: { "p_name": string,"p_timezone": string }; Returns: string
                           },
"join_household":
{ Args: { "p_invite_code": string }; Returns: string
                           },
"save_push_subscription":
{ Args: { "p_auth": string,"p_endpoint": string,"p_p256dh": string,"p_user_agent"?: string }; Returns: string
                           },
"spend_gift_card":
{ Args: { "p_amount": number,"p_id": string }; Returns: {
              "attachment_path": string,"deleted": boolean,"remaining": number
            }[]
                           },
"uncomplete_task":
{ Args: { "p_completion_id"?: string,"p_task_id": string }; Returns: {
              "completed_at": string,"due_date": string,"last_completed_at": string
            }[]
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

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            
          }
        }
} as const
