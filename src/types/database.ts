// Generated from the production schema with `npm run db:types`. Do not edit by hand.
// Not yet wired into the Supabase clients: new code can use Tables<'name'> / TablesInsert<'name'>;
// existing modules move over one at a time (see the handbook, F06).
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
    PostgrestVersion: "14.15"
  }
  public: {
    Tables: {
      ai_insights: {
        Row: {
          confidence: number | null
          content: NonNullable<Json>
          created_at: string
          entity_id: string
          entity_type: string
          expires_at: string | null
          id: string
          insight_type: string
          metadata: NonNullable<Json>
          user_id: string
        }
        ComputedFields: never
        Insert: {
          confidence?: number | null
          content: NonNullable<Json>
          created_at?: string
          entity_id: string
          entity_type: string
          expires_at?: string | null
          id?: string
          insight_type: string
          metadata?: NonNullable<Json>
          user_id?: string
        }
        Update: {
          confidence?: number | null
          content?: NonNullable<Json>
          created_at?: string
          entity_id?: string
          entity_type?: string
          expires_at?: string | null
          id?: string
          insight_type?: string
          metadata?: NonNullable<Json>
          user_id?: string
        }
        Relationships: []
      }
      ai_request_limits: {
        Row: {
          day_at: string
          day_count: number
          minute_at: string
          minute_count: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          day_at: string
          day_count: number
          minute_at: string
          minute_count: number
          user_id: string
        }
        Update: {
          day_at?: string
          day_count?: number
          minute_at?: string
          minute_count?: number
          user_id?: string
        }
        Relationships: []
      }
      ai_usage: {
        Row: {
          completion_tokens: number
          created_at: string
          error_message: string | null
          estimated_cost: number
          feature: string
          id: string
          model: string
          prompt_tokens: number
          request_data: NonNullable<Json>
          response_time_ms: number | null
          status: string
          total_tokens: number
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          completion_tokens?: number
          created_at?: string
          error_message?: string | null
          estimated_cost?: number
          feature: string
          id?: string
          model: string
          prompt_tokens?: number
          request_data?: NonNullable<Json>
          response_time_ms?: number | null
          status: string
          total_tokens?: number
          user_id?: string | null
        }
        Update: {
          completion_tokens?: number
          created_at?: string
          error_message?: string | null
          estimated_cost?: number
          feature?: string
          id?: string
          model?: string
          prompt_tokens?: number
          request_data?: NonNullable<Json>
          response_time_ms?: number | null
          status?: string
          total_tokens?: number
          user_id?: string | null
        }
        Relationships: []
      }
      assets: {
        Row: {
          created_at: string | null
          description: string | null
          event_id: string | null
          file_size: number | null
          file_type: string
          file_url: string
          filename: string
          id: string
          is_new: boolean | null
          mime_type: string | null
          tags: string[] | null
          task_id: string | null
          title: string | null
          updated_at: string | null
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          description?: string | null
          event_id?: string | null
          file_size?: number | null
          file_type: string
          file_url: string
          filename: string
          id?: string
          is_new?: boolean | null
          mime_type?: string | null
          tags?: string[] | null
          task_id?: string | null
          title?: string | null
          updated_at?: string | null
          uploaded_by?: string | null
        }
        Update: {
          created_at?: string | null
          description?: string | null
          event_id?: string | null
          file_size?: number | null
          file_type?: string
          file_url?: string
          filename?: string
          id?: string
          is_new?: boolean | null
          mime_type?: string | null
          tags?: string[] | null
          task_id?: string | null
          title?: string | null
          updated_at?: string | null
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "assets_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assets_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      attendee_stays: {
        Row: {
          attendee_id: string
          check_in: string | null
          check_out: string | null
          confirmation_number: string | null
          created_at: string
          created_by: string | null
          currency: string
          edition_hotel_id: string | null
          hotel_name: string
          id: string
          is_demo: boolean
          nightly_rate_minor: number | null
          notes: string | null
          occupants: number
          organization_id: string
          total_minor: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attendee_id: string
          check_in?: string | null
          check_out?: string | null
          confirmation_number?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string
          edition_hotel_id?: string | null
          hotel_name: string
          id?: string
          is_demo?: boolean
          nightly_rate_minor?: number | null
          notes?: string | null
          occupants?: number
          organization_id: string
          total_minor?: number | null
          updated_at?: string
        }
        Update: {
          attendee_id?: string
          check_in?: string | null
          check_out?: string | null
          confirmation_number?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string
          edition_hotel_id?: string | null
          hotel_name?: string
          id?: string
          is_demo?: boolean
          nightly_rate_minor?: number | null
          notes?: string | null
          occupants?: number
          organization_id?: string
          total_minor?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendee_stays_attendee_id_fkey"
            columns: ["attendee_id"]
            isOneToOne: false
            referencedRelation: "participation_attendees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendee_stays_edition_hotel_id_fkey"
            columns: ["edition_hotel_id"]
            isOneToOne: false
            referencedRelation: "edition_hotels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendee_stays_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      company_intelligence: {
        Row: {
          ai_behaviors: Json | null
          ai_strategic_notes: Json | null
          company_description: string | null
          company_stage: string | null
          compliance_requirements: Json | null
          core_products: Json | null
          created_at: string | null
          followup_style: string | null
          icp_data: Json | null
          id: string
          is_draft: boolean | null
          key_differentiators: Json | null
          organization_id: string
          primary_business_goal: string | null
          primary_market: string | null
          risk_tolerance: string | null
          sales_cycle_length: string | null
          strategic_notes: string | null
          target_industries: Json | null
          tone_preference: string | null
          typical_deal_size: Json | null
          typical_deal_size_max: number | null
          typical_deal_size_min: number | null
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ai_behaviors?: Json | null
          ai_strategic_notes?: Json | null
          company_description?: string | null
          company_stage?: string | null
          compliance_requirements?: Json | null
          core_products?: Json | null
          created_at?: string | null
          followup_style?: string | null
          icp_data?: Json | null
          id?: string
          is_draft?: boolean | null
          key_differentiators?: Json | null
          organization_id: string
          primary_business_goal?: string | null
          primary_market?: string | null
          risk_tolerance?: string | null
          sales_cycle_length?: string | null
          strategic_notes?: string | null
          target_industries?: Json | null
          tone_preference?: string | null
          typical_deal_size?: Json | null
          typical_deal_size_max?: number | null
          typical_deal_size_min?: number | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          ai_behaviors?: Json | null
          ai_strategic_notes?: Json | null
          company_description?: string | null
          company_stage?: string | null
          compliance_requirements?: Json | null
          core_products?: Json | null
          created_at?: string | null
          followup_style?: string | null
          icp_data?: Json | null
          id?: string
          is_draft?: boolean | null
          key_differentiators?: Json | null
          organization_id?: string
          primary_business_goal?: string | null
          primary_market?: string | null
          risk_tolerance?: string | null
          sales_cycle_length?: string | null
          strategic_notes?: string | null
          target_industries?: Json | null
          tone_preference?: string | null
          typical_deal_size?: Json | null
          typical_deal_size_max?: number | null
          typical_deal_size_min?: number | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_intelligence_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      company_participations: {
        Row: {
          booth_number: string | null
          created_at: string
          created_by: string | null
          decision_notes: string | null
          edition_id: string
          event_id: string | null
          id: string
          lead_capture_method: string | null
          outcome: string | null
          owner_id: string | null
          owner_names: string | null
          package_name: string | null
          participation_type: string
          relevance_score: number | null
          stage: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          booth_number?: string | null
          created_at?: string
          created_by?: string | null
          decision_notes?: string | null
          edition_id: string
          event_id?: string | null
          id?: string
          lead_capture_method?: string | null
          outcome?: string | null
          owner_id?: string | null
          owner_names?: string | null
          package_name?: string | null
          participation_type: string
          relevance_score?: number | null
          stage?: string
          updated_at?: string
        }
        Update: {
          booth_number?: string | null
          created_at?: string
          created_by?: string | null
          decision_notes?: string | null
          edition_id?: string
          event_id?: string | null
          id?: string
          lead_capture_method?: string | null
          outcome?: string | null
          owner_id?: string | null
          owner_names?: string | null
          package_name?: string | null
          participation_type?: string
          relevance_score?: number | null
          stage?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_participations_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: true
            referencedRelation: "atlas_missing_required"
            referencedColumns: ["edition_id"]
          },
          {
            foreignKeyName: "company_participations_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: true
            referencedRelation: "event_editions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_participations_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: true
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      company_watchlist: {
        Row: {
          company_name: string
          created_at: string
          id: string
          notes: string | null
          tag: string
        }
        ComputedFields: never
        Insert: {
          company_name: string
          created_at?: string
          id?: string
          notes?: string | null
          tag: string
        }
        Update: {
          company_name?: string
          created_at?: string
          id?: string
          notes?: string | null
          tag?: string
        }
        Relationships: []
      }
      edition_audience: {
        Row: {
          actual_attendees: number | null
          company_sizes: Json | null
          edition_id: string
          exhibitor_count: number | null
          expected_attendees: number | null
          industries: Json | null
          job_levels: Json | null
          regions: Json | null
          speaker_count: number | null
          track_count: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          actual_attendees?: number | null
          company_sizes?: Json | null
          edition_id: string
          exhibitor_count?: number | null
          expected_attendees?: number | null
          industries?: Json | null
          job_levels?: Json | null
          regions?: Json | null
          speaker_count?: number | null
          track_count?: number | null
          updated_at?: string
        }
        Update: {
          actual_attendees?: number | null
          company_sizes?: Json | null
          edition_id?: string
          exhibitor_count?: number | null
          expected_attendees?: number | null
          industries?: Json | null
          job_levels?: Json | null
          regions?: Json | null
          speaker_count?: number | null
          track_count?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "edition_audience_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: true
            referencedRelation: "atlas_missing_required"
            referencedColumns: ["edition_id"]
          },
          {
            foreignKeyName: "edition_audience_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: true
            referencedRelation: "event_editions"
            referencedColumns: ["id"]
          },
        ]
      }
      edition_changes: {
        Row: {
          detected_at: string
          edition_id: string
          field_key: string
          id: string
          new_value: Json | null
          old_value: Json | null
          reviewed_at: string | null
          reviewed_by: string | null
          severity: string
          source_id: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          detected_at?: string
          edition_id: string
          field_key: string
          id?: string
          new_value?: Json | null
          old_value?: Json | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          severity?: string
          source_id?: string | null
          status?: string
        }
        Update: {
          detected_at?: string
          edition_id?: string
          field_key?: string
          id?: string
          new_value?: Json | null
          old_value?: Json | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          severity?: string
          source_id?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "edition_changes_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "atlas_missing_required"
            referencedColumns: ["edition_id"]
          },
          {
            foreignKeyName: "edition_changes_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "event_editions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "edition_changes_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      edition_deadlines: {
        Row: {
          deadline_type: string
          due_date: string
          edition_id: string
          id: string
          label: string | null
          notes: string | null
          page: number | null
          quote: string | null
          source_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          deadline_type: string
          due_date: string
          edition_id: string
          id?: string
          label?: string | null
          notes?: string | null
          page?: number | null
          quote?: string | null
          source_id?: string | null
          updated_at?: string
        }
        Update: {
          deadline_type?: string
          due_date?: string
          edition_id?: string
          id?: string
          label?: string | null
          notes?: string | null
          page?: number | null
          quote?: string | null
          source_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "edition_deadlines_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "atlas_missing_required"
            referencedColumns: ["edition_id"]
          },
          {
            foreignKeyName: "edition_deadlines_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "event_editions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "edition_deadlines_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      edition_documents: {
        Row: {
          created_at: string
          doc_type: string
          edition_id: string
          extracted_at: string | null
          extraction: Json | null
          file_size: number | null
          id: string
          mime_type: string | null
          parse_error: string | null
          parse_status: string
          reviewed_at: string | null
          reviewed_by: string | null
          source_id: string
          title: string | null
          updated_at: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          doc_type: string
          edition_id: string
          extracted_at?: string | null
          extraction?: Json | null
          file_size?: number | null
          id?: string
          mime_type?: string | null
          parse_error?: string | null
          parse_status?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          source_id: string
          title?: string | null
          updated_at?: string
          uploaded_by?: string | null
        }
        Update: {
          created_at?: string
          doc_type?: string
          edition_id?: string
          extracted_at?: string | null
          extraction?: Json | null
          file_size?: number | null
          id?: string
          mime_type?: string | null
          parse_error?: string | null
          parse_status?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          source_id?: string
          title?: string | null
          updated_at?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "edition_documents_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "atlas_missing_required"
            referencedColumns: ["edition_id"]
          },
          {
            foreignKeyName: "edition_documents_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "event_editions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "edition_documents_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      edition_exhibitors: {
        Row: {
          booth_number: string | null
          company_name: string
          edition_id: string
          id: string
          is_sponsor: boolean
          page: number | null
          quote: string | null
          source_id: string | null
          tier: string | null
          website_url: string | null
        }
        ComputedFields: never
        Insert: {
          booth_number?: string | null
          company_name: string
          edition_id: string
          id?: string
          is_sponsor?: boolean
          page?: number | null
          quote?: string | null
          source_id?: string | null
          tier?: string | null
          website_url?: string | null
        }
        Update: {
          booth_number?: string | null
          company_name?: string
          edition_id?: string
          id?: string
          is_sponsor?: boolean
          page?: number | null
          quote?: string | null
          source_id?: string | null
          tier?: string | null
          website_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "edition_exhibitors_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "atlas_missing_required"
            referencedColumns: ["edition_id"]
          },
          {
            foreignKeyName: "edition_exhibitors_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "event_editions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "edition_exhibitors_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      edition_facts: {
        Row: {
          confidence: number | null
          edition_id: string
          extracted_at: string
          field_key: string
          id: string
          is_current: boolean
          page: number | null
          quote: string | null
          source_id: string | null
          value: NonNullable<Json>
          verified_at: string | null
          verified_by: string | null
        }
        ComputedFields: never
        Insert: {
          confidence?: number | null
          edition_id: string
          extracted_at?: string
          field_key: string
          id?: string
          is_current?: boolean
          page?: number | null
          quote?: string | null
          source_id?: string | null
          value: NonNullable<Json>
          verified_at?: string | null
          verified_by?: string | null
        }
        Update: {
          confidence?: number | null
          edition_id?: string
          extracted_at?: string
          field_key?: string
          id?: string
          is_current?: boolean
          page?: number | null
          quote?: string | null
          source_id?: string | null
          value?: NonNullable<Json>
          verified_at?: string | null
          verified_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "edition_facts_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "atlas_missing_required"
            referencedColumns: ["edition_id"]
          },
          {
            foreignKeyName: "edition_facts_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "event_editions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "edition_facts_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      edition_hotels: {
        Row: {
          address: string | null
          booking_deadline: string | null
          booking_url: string | null
          created_at: string
          created_by: string | null
          currency: string | null
          distance_note: string | null
          edition_id: string
          id: string
          name: string
          nightly_rate: number | null
          notes: string | null
          page: number | null
          quote: string | null
          sort_order: number
          source_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          booking_deadline?: string | null
          booking_url?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string | null
          distance_note?: string | null
          edition_id: string
          id?: string
          name: string
          nightly_rate?: number | null
          notes?: string | null
          page?: number | null
          quote?: string | null
          sort_order?: number
          source_id?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          booking_deadline?: string | null
          booking_url?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string | null
          distance_note?: string | null
          edition_id?: string
          id?: string
          name?: string
          nightly_rate?: number | null
          notes?: string | null
          page?: number | null
          quote?: string | null
          sort_order?: number
          source_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "edition_hotels_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "atlas_missing_required"
            referencedColumns: ["edition_id"]
          },
          {
            foreignKeyName: "edition_hotels_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "event_editions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "edition_hotels_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      edition_logistics: {
        Row: {
          booth_inclusions: string | null
          edition_id: string
          hotel_notes: string | null
          lead_capture_method: string | null
          price_list: Json | null
          service_contractors: string[]
          shipping_notes: string | null
          travel_notes: string | null
          updated_at: string
          venue_rules: string | null
          venue_shipping_address: string | null
          warehouse_address: string | null
        }
        ComputedFields: never
        Insert: {
          booth_inclusions?: string | null
          edition_id: string
          hotel_notes?: string | null
          lead_capture_method?: string | null
          price_list?: Json | null
          service_contractors?: string[]
          shipping_notes?: string | null
          travel_notes?: string | null
          updated_at?: string
          venue_rules?: string | null
          venue_shipping_address?: string | null
          warehouse_address?: string | null
        }
        Update: {
          booth_inclusions?: string | null
          edition_id?: string
          hotel_notes?: string | null
          lead_capture_method?: string | null
          price_list?: Json | null
          service_contractors?: string[]
          shipping_notes?: string | null
          travel_notes?: string | null
          updated_at?: string
          venue_rules?: string | null
          venue_shipping_address?: string | null
          warehouse_address?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "edition_logistics_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: true
            referencedRelation: "atlas_missing_required"
            referencedColumns: ["edition_id"]
          },
          {
            foreignKeyName: "edition_logistics_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: true
            referencedRelation: "event_editions"
            referencedColumns: ["id"]
          },
        ]
      }
      edition_news: {
        Row: {
          edition_id: string
          id: string
          published_at: string | null
          source_id: string | null
          summary: string | null
          title: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          edition_id: string
          id?: string
          published_at?: string | null
          source_id?: string | null
          summary?: string | null
          title: string
          url?: string | null
        }
        Update: {
          edition_id?: string
          id?: string
          published_at?: string | null
          source_id?: string | null
          summary?: string | null
          title?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "edition_news_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "atlas_missing_required"
            referencedColumns: ["edition_id"]
          },
          {
            foreignKeyName: "edition_news_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "event_editions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "edition_news_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      edition_sessions: {
        Row: {
          edition_id: string
          ends_at: string | null
          id: string
          page: number | null
          quote: string | null
          source_id: string | null
          speakers: string[]
          starts_at: string
          title: string
          topic: string | null
          track: string | null
        }
        ComputedFields: never
        Insert: {
          edition_id: string
          ends_at?: string | null
          id?: string
          page?: number | null
          quote?: string | null
          source_id?: string | null
          speakers?: string[]
          starts_at: string
          title: string
          topic?: string | null
          track?: string | null
        }
        Update: {
          edition_id?: string
          ends_at?: string | null
          id?: string
          page?: number | null
          quote?: string | null
          source_id?: string | null
          speakers?: string[]
          starts_at?: string
          title?: string
          topic?: string | null
          track?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "edition_sessions_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "atlas_missing_required"
            referencedColumns: ["edition_id"]
          },
          {
            foreignKeyName: "edition_sessions_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "event_editions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "edition_sessions_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      edition_speakers: {
        Row: {
          company: string | null
          edition_id: string
          id: string
          is_keynote: boolean
          name: string
          page: number | null
          quote: string | null
          source_id: string | null
          talk_title: string | null
          title: string | null
        }
        ComputedFields: never
        Insert: {
          company?: string | null
          edition_id: string
          id?: string
          is_keynote?: boolean
          name: string
          page?: number | null
          quote?: string | null
          source_id?: string | null
          talk_title?: string | null
          title?: string | null
        }
        Update: {
          company?: string | null
          edition_id?: string
          id?: string
          is_keynote?: boolean
          name?: string
          page?: number | null
          quote?: string | null
          source_id?: string | null
          talk_title?: string | null
          title?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "edition_speakers_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "atlas_missing_required"
            referencedColumns: ["edition_id"]
          },
          {
            foreignKeyName: "edition_speakers_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "event_editions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "edition_speakers_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      email_template_blocks: {
        Row: {
          ai_guidance: string | null
          allowed_vars: string[]
          block_type: Database["public"]["Enums"]["email_block_type"]
          content: string
          created_at: string
          id: string
          sort_order: number
          template_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ai_guidance?: string | null
          allowed_vars?: string[]
          block_type: Database["public"]["Enums"]["email_block_type"]
          content?: string
          created_at?: string
          id?: string
          sort_order?: number
          template_id: string
          updated_at?: string
        }
        Update: {
          ai_guidance?: string | null
          allowed_vars?: string[]
          block_type?: Database["public"]["Enums"]["email_block_type"]
          content?: string
          created_at?: string
          id?: string
          sort_order?: number
          template_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_template_blocks_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "email_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      email_template_ctas: {
        Row: {
          created_at: string
          cta_text: string
          cta_type: Database["public"]["Enums"]["email_cta_type"]
          cta_url: string | null
          id: string
          template_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          cta_text?: string
          cta_type?: Database["public"]["Enums"]["email_cta_type"]
          cta_url?: string | null
          id?: string
          template_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          cta_text?: string
          cta_type?: Database["public"]["Enums"]["email_cta_type"]
          cta_url?: string | null
          id?: string
          template_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_template_ctas_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: true
            referencedRelation: "email_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      email_template_subjects: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          sort_order: number
          subject: string
          template_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          sort_order?: number
          subject: string
          template_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          sort_order?: number
          subject?: string
          template_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_template_subjects_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "email_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      email_templates: {
        Row: {
          category: Database["public"]["Enums"]["email_template_category"]
          created_at: string
          created_by: string | null
          deleted_at: string | null
          forbidden_claims: string[]
          goal: Database["public"]["Enums"]["email_template_goal"]
          id: string
          is_system: boolean
          language: Database["public"]["Enums"]["email_template_language"]
          max_words: number | null
          name: string
          notes: string | null
          personas: string[]
          status: Database["public"]["Enums"]["email_template_status"]
          tone: Database["public"]["Enums"]["email_template_tone"]
          updated_at: string
          updated_by: string | null
          usage_count: number
          version: number
        }
        ComputedFields: never
        Insert: {
          category: Database["public"]["Enums"]["email_template_category"]
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          forbidden_claims?: string[]
          goal: Database["public"]["Enums"]["email_template_goal"]
          id?: string
          is_system?: boolean
          language?: Database["public"]["Enums"]["email_template_language"]
          max_words?: number | null
          name: string
          notes?: string | null
          personas?: string[]
          status?: Database["public"]["Enums"]["email_template_status"]
          tone?: Database["public"]["Enums"]["email_template_tone"]
          updated_at?: string
          updated_by?: string | null
          usage_count?: number
          version?: number
        }
        Update: {
          category?: Database["public"]["Enums"]["email_template_category"]
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          forbidden_claims?: string[]
          goal?: Database["public"]["Enums"]["email_template_goal"]
          id?: string
          is_system?: boolean
          language?: Database["public"]["Enums"]["email_template_language"]
          max_words?: number | null
          name?: string
          notes?: string | null
          personas?: string[]
          status?: Database["public"]["Enums"]["email_template_status"]
          tone?: Database["public"]["Enums"]["email_template_tone"]
          updated_at?: string
          updated_by?: string | null
          usage_count?: number
          version?: number
        }
        Relationships: []
      }
      event_assets: {
        Row: {
          created_at: string
          deleted_at: string | null
          event_id: string
          file_size: number | null
          file_type: string | null
          file_url: string
          filename: string
          id: string
          is_latest_version: boolean | null
          is_synthetic: boolean | null
          metadata: Json | null
          mime_type: string | null
          updated_at: string
          uploaded_by: string | null
          version: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          event_id: string
          file_size?: number | null
          file_type?: string | null
          file_url: string
          filename: string
          id?: string
          is_latest_version?: boolean | null
          is_synthetic?: boolean | null
          metadata?: Json | null
          mime_type?: string | null
          updated_at?: string
          uploaded_by?: string | null
          version?: number | null
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          event_id?: string
          file_size?: number | null
          file_type?: string | null
          file_url?: string
          filename?: string
          id?: string
          is_latest_version?: boolean | null
          is_synthetic?: boolean | null
          metadata?: Json | null
          mime_type?: string | null
          updated_at?: string
          uploaded_by?: string | null
          version?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "event_assets_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      event_comments: {
        Row: {
          author_email: string
          body: string
          created_at: string | null
          event_id: string
          id: string
        }
        ComputedFields: never
        Insert: {
          author_email: string
          body: string
          created_at?: string | null
          event_id: string
          id?: string
        }
        Update: {
          author_email?: string
          body?: string
          created_at?: string | null
          event_id?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_comments_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      event_discovery_queue: {
        Row: {
          created_at: string | null
          event_data: NonNullable<Json>
          existing_event_id: string | null
          id: string
          imported_event_id: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          type: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          event_data: NonNullable<Json>
          existing_event_id?: string | null
          id?: string
          imported_event_id?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          type?: string
        }
        Update: {
          created_at?: string | null
          event_data?: NonNullable<Json>
          existing_event_id?: string | null
          id?: string
          imported_event_id?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_discovery_queue_existing_event_id_fkey"
            columns: ["existing_event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_discovery_queue_imported_event_id_fkey"
            columns: ["imported_event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      event_editions: {
        Row: {
          accepts_exhibitors: boolean | null
          accepts_sponsors: boolean | null
          attendance_mode: string | null
          city: string | null
          country: string | null
          crawl_error: string | null
          crawl_lease_until: string | null
          crawl_pages: NonNullable<Json>
          created_at: string
          date_precision: string
          edition_key: string | null
          edition_url: string | null
          end_date: string | null
          expo_hours: string | null
          id: string
          last_crawled_at: string | null
          legacy_event_id: string | null
          name: string
          next_crawl_at: string | null
          series_id: string
          start_date: string | null
          status: string | null
          timezone: string | null
          updated_at: string
          venue: string | null
          venue_address: string | null
          year: number
        }
        ComputedFields: never
        Insert: {
          accepts_exhibitors?: boolean | null
          accepts_sponsors?: boolean | null
          attendance_mode?: string | null
          city?: string | null
          country?: string | null
          crawl_error?: string | null
          crawl_lease_until?: string | null
          crawl_pages?: NonNullable<Json>
          created_at?: string
          date_precision?: string
          edition_key?: string | null
          edition_url?: string | null
          end_date?: string | null
          expo_hours?: string | null
          id?: string
          last_crawled_at?: string | null
          legacy_event_id?: string | null
          name: string
          next_crawl_at?: string | null
          series_id: string
          start_date?: string | null
          status?: string | null
          timezone?: string | null
          updated_at?: string
          venue?: string | null
          venue_address?: string | null
          year: number
        }
        Update: {
          accepts_exhibitors?: boolean | null
          accepts_sponsors?: boolean | null
          attendance_mode?: string | null
          city?: string | null
          country?: string | null
          crawl_error?: string | null
          crawl_lease_until?: string | null
          crawl_pages?: NonNullable<Json>
          created_at?: string
          date_precision?: string
          edition_key?: string | null
          edition_url?: string | null
          end_date?: string | null
          expo_hours?: string | null
          id?: string
          last_crawled_at?: string | null
          legacy_event_id?: string | null
          name?: string
          next_crawl_at?: string | null
          series_id?: string
          start_date?: string | null
          status?: string | null
          timezone?: string | null
          updated_at?: string
          venue?: string | null
          venue_address?: string | null
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "event_editions_legacy_event_id_fkey"
            columns: ["legacy_event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_editions_series_id_fkey"
            columns: ["series_id"]
            isOneToOne: false
            referencedRelation: "atlas_missing_required"
            referencedColumns: ["series_id"]
          },
          {
            foreignKeyName: "event_editions_series_id_fkey"
            columns: ["series_id"]
            isOneToOne: false
            referencedRelation: "event_series"
            referencedColumns: ["id"]
          },
        ]
      }
      event_search_imports: {
        Row: {
          created_at: string
          event_id: string | null
          job_id: string
          queue_id: string | null
          result_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_id?: string | null
          job_id: string
          queue_id?: string | null
          result_id: string
        }
        Update: {
          created_at?: string
          event_id?: string | null
          job_id?: string
          queue_id?: string | null
          result_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_search_imports_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_search_imports_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "event_search_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_search_imports_queue_id_fkey"
            columns: ["queue_id"]
            isOneToOne: false
            referencedRelation: "event_discovery_queue"
            referencedColumns: ["id"]
          },
        ]
      }
      event_search_jobs: {
        Row: {
          attempts: number
          candidates: NonNullable<Json>
          counts: NonNullable<Json>
          created_at: string
          criteria: NonNullable<Json>
          environment: string
          error: string | null
          id: string
          lease_token: string | null
          lease_until: string | null
          queries: NonNullable<Json>
          results: NonNullable<Json>
          stage: string
          status: string
          updated_at: string
          user_id: string
          warnings: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          candidates?: NonNullable<Json>
          counts?: NonNullable<Json>
          created_at?: string
          criteria: NonNullable<Json>
          environment: string
          error?: string | null
          id?: string
          lease_token?: string | null
          lease_until?: string | null
          queries?: NonNullable<Json>
          results?: NonNullable<Json>
          stage?: string
          status?: string
          updated_at?: string
          user_id: string
          warnings?: NonNullable<Json>
        }
        Update: {
          attempts?: number
          candidates?: NonNullable<Json>
          counts?: NonNullable<Json>
          created_at?: string
          criteria?: NonNullable<Json>
          environment?: string
          error?: string | null
          id?: string
          lease_token?: string | null
          lease_until?: string | null
          queries?: NonNullable<Json>
          results?: NonNullable<Json>
          stage?: string
          status?: string
          updated_at?: string
          user_id?: string
          warnings?: NonNullable<Json>
        }
        Relationships: []
      }
      event_series: {
        Row: {
          aliases: string[]
          categories: string[]
          created_at: string
          description: string | null
          format: string | null
          founded_year: number | null
          frequency: string | null
          id: string
          name: string
          organizer: string | null
          series_key: string | null
          social_links: NonNullable<Json>
          updated_at: string
          website_url: string | null
        }
        ComputedFields: never
        Insert: {
          aliases?: string[]
          categories?: string[]
          created_at?: string
          description?: string | null
          format?: string | null
          founded_year?: number | null
          frequency?: string | null
          id?: string
          name: string
          organizer?: string | null
          series_key?: string | null
          social_links?: NonNullable<Json>
          updated_at?: string
          website_url?: string | null
        }
        Update: {
          aliases?: string[]
          categories?: string[]
          created_at?: string
          description?: string | null
          format?: string | null
          founded_year?: number | null
          frequency?: string | null
          id?: string
          name?: string
          organizer?: string | null
          series_key?: string | null
          social_links?: NonNullable<Json>
          updated_at?: string
          website_url?: string | null
        }
        Relationships: []
      }
      eventra_members: {
        Row: {
          created_at: string
          organization_id: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          organization_id: string
          role?: string
          user_id: string
        }
        Update: {
          created_at?: string
          organization_id?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "eventra_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      events: {
        Row: {
          actual_leads: number | null
          actual_revenue: number | null
          budget_breakdown: Json | null
          core_message: string | null
          created_at: string
          deleted_at: string | null
          description: string | null
          discovery_priority: string | null
          end_date: string | null
          engagement_type: string | null
          event_type: string
          expected_attendees: number | null
          external_id: string | null
          focus_area: string | null
          goal_statement: string | null
          id: string
          industry: string | null
          is_synthetic: boolean | null
          key_cta: string | null
          location: string | null
          metadata: Json | null
          name: string
          owner_id: string
          primary_offering: string | null
          share_expires_at: string | null
          share_token: string | null
          source: string
          start_date: string | null
          status: string
          target_audience: string | null
          target_leads: number | null
          target_revenue: number | null
          total_budget: number | null
          updated_at: string
          url: string | null
          venue: string | null
          website_url: string | null
        }
        ComputedFields: never
        Insert: {
          actual_leads?: number | null
          actual_revenue?: number | null
          budget_breakdown?: Json | null
          core_message?: string | null
          created_at?: string
          deleted_at?: string | null
          description?: string | null
          discovery_priority?: string | null
          end_date?: string | null
          engagement_type?: string | null
          event_type: string
          expected_attendees?: number | null
          external_id?: string | null
          focus_area?: string | null
          goal_statement?: string | null
          id?: string
          industry?: string | null
          is_synthetic?: boolean | null
          key_cta?: string | null
          location?: string | null
          metadata?: Json | null
          name: string
          owner_id: string
          primary_offering?: string | null
          share_expires_at?: string | null
          share_token?: string | null
          source?: string
          start_date?: string | null
          status?: string
          target_audience?: string | null
          target_leads?: number | null
          target_revenue?: number | null
          total_budget?: number | null
          updated_at?: string
          url?: string | null
          venue?: string | null
          website_url?: string | null
        }
        Update: {
          actual_leads?: number | null
          actual_revenue?: number | null
          budget_breakdown?: Json | null
          core_message?: string | null
          created_at?: string
          deleted_at?: string | null
          description?: string | null
          discovery_priority?: string | null
          end_date?: string | null
          engagement_type?: string | null
          event_type?: string
          expected_attendees?: number | null
          external_id?: string | null
          focus_area?: string | null
          goal_statement?: string | null
          id?: string
          industry?: string | null
          is_synthetic?: boolean | null
          key_cta?: string | null
          location?: string | null
          metadata?: Json | null
          name?: string
          owner_id?: string
          primary_offering?: string | null
          share_expires_at?: string | null
          share_token?: string | null
          source?: string
          start_date?: string | null
          status?: string
          target_audience?: string | null
          target_leads?: number | null
          target_revenue?: number | null
          total_budget?: number | null
          updated_at?: string
          url?: string | null
          venue?: string | null
          website_url?: string | null
        }
        Relationships: []
      }
      follow_up_records: {
        Row: {
          completed_at: string
          content: string | null
          created_at: string
          created_by: string
          deleted_at: string | null
          direction: string | null
          id: string
          interaction_type: string
          is_synthetic: boolean | null
          lead_id: string
          metadata: Json | null
          next_action: string | null
          next_action_due: string | null
          outcome: string | null
          response_received: boolean | null
          scheduled_at: string | null
          status: string | null
          subject: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string
          content?: string | null
          created_at?: string
          created_by: string
          deleted_at?: string | null
          direction?: string | null
          id?: string
          interaction_type: string
          is_synthetic?: boolean | null
          lead_id: string
          metadata?: Json | null
          next_action?: string | null
          next_action_due?: string | null
          outcome?: string | null
          response_received?: boolean | null
          scheduled_at?: string | null
          status?: string | null
          subject?: string | null
          updated_at?: string
        }
        Update: {
          completed_at?: string
          content?: string | null
          created_at?: string
          created_by?: string
          deleted_at?: string | null
          direction?: string | null
          id?: string
          interaction_type?: string
          is_synthetic?: boolean | null
          lead_id?: string
          metadata?: Json | null
          next_action?: string | null
          next_action_due?: string | null
          outcome?: string | null
          response_received?: boolean | null
          scheduled_at?: string | null
          status?: string | null
          subject?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "follow_up_records_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_activities: {
        Row: {
          activity_data: Json | null
          activity_type: string
          created_at: string | null
          created_by: string | null
          id: string
          lead_id: string
        }
        ComputedFields: never
        Insert: {
          activity_data?: Json | null
          activity_type: string
          created_at?: string | null
          created_by?: string | null
          id?: string
          lead_id: string
        }
        Update: {
          activity_data?: Json | null
          activity_type?: string
          created_at?: string | null
          created_by?: string | null
          id?: string
          lead_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_activities_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      leads: {
        Row: {
          ai_summary: string | null
          budget_mentioned: boolean | null
          budget_range: string | null
          captured_at: string
          closed_amount: number | null
          closed_at: string | null
          company: string
          company_domain: string | null
          created_at: string
          crm_opportunity_id: string | null
          crm_synced_at: string | null
          decision_maker: boolean | null
          deleted_at: string | null
          email: string
          event_id: string | null
          extracted_competitors: Json | null
          extracted_needs: Json | null
          first_name: string
          id: string
          industry: string | null
          is_synthetic: boolean | null
          job_title: string | null
          last_contacted_at: string | null
          last_name: string
          location: string | null
          metadata: Json | null
          next_action: string | null
          next_action_due: string | null
          normalized_email: string | null
          opportunity_amount: number | null
          owner_id: string
          phone: string | null
          priority: string
          raw_notes: string | null
          stage: string | null
          timeline: string | null
          timeline_mentioned: boolean | null
          updated_at: string
          use_case: string | null
        }
        ComputedFields: never
        Insert: {
          ai_summary?: string | null
          budget_mentioned?: boolean | null
          budget_range?: string | null
          captured_at?: string
          closed_amount?: number | null
          closed_at?: string | null
          company: string
          company_domain?: string | null
          created_at?: string
          crm_opportunity_id?: string | null
          crm_synced_at?: string | null
          decision_maker?: boolean | null
          deleted_at?: string | null
          email: string
          event_id?: string | null
          extracted_competitors?: Json | null
          extracted_needs?: Json | null
          first_name: string
          id?: string
          industry?: string | null
          is_synthetic?: boolean | null
          job_title?: string | null
          last_contacted_at?: string | null
          last_name: string
          location?: string | null
          metadata?: Json | null
          next_action?: string | null
          next_action_due?: string | null
          normalized_email?: string | null
          opportunity_amount?: number | null
          owner_id?: string
          phone?: string | null
          priority?: string
          raw_notes?: string | null
          stage?: string | null
          timeline?: string | null
          timeline_mentioned?: boolean | null
          updated_at?: string
          use_case?: string | null
        }
        Update: {
          ai_summary?: string | null
          budget_mentioned?: boolean | null
          budget_range?: string | null
          captured_at?: string
          closed_amount?: number | null
          closed_at?: string | null
          company?: string
          company_domain?: string | null
          created_at?: string
          crm_opportunity_id?: string | null
          crm_synced_at?: string | null
          decision_maker?: boolean | null
          deleted_at?: string | null
          email?: string
          event_id?: string | null
          extracted_competitors?: Json | null
          extracted_needs?: Json | null
          first_name?: string
          id?: string
          industry?: string | null
          is_synthetic?: boolean | null
          job_title?: string | null
          last_contacted_at?: string | null
          last_name?: string
          location?: string | null
          metadata?: Json | null
          next_action?: string | null
          next_action_due?: string | null
          normalized_email?: string | null
          opportunity_amount?: number | null
          owner_id?: string
          phone?: string | null
          priority?: string
          raw_notes?: string | null
          stage?: string | null
          timeline?: string | null
          timeline_mentioned?: boolean | null
          updated_at?: string
          use_case?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "leads_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      meetings: {
        Row: {
          ai_summary: string | null
          attendees: Json | null
          created_at: string
          deleted_at: string | null
          duration_minutes: number | null
          event_id: string
          id: string
          is_synthetic: boolean | null
          location: string | null
          meeting_type: string | null
          metadata: Json | null
          next_actions: Json | null
          notes: string | null
          related_lead_id: string | null
          scheduled_at: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ai_summary?: string | null
          attendees?: Json | null
          created_at?: string
          deleted_at?: string | null
          duration_minutes?: number | null
          event_id: string
          id?: string
          is_synthetic?: boolean | null
          location?: string | null
          meeting_type?: string | null
          metadata?: Json | null
          next_actions?: Json | null
          notes?: string | null
          related_lead_id?: string | null
          scheduled_at: string
          title: string
          updated_at?: string
        }
        Update: {
          ai_summary?: string | null
          attendees?: Json | null
          created_at?: string
          deleted_at?: string | null
          duration_minutes?: number | null
          event_id?: string
          id?: string
          is_synthetic?: boolean | null
          location?: string | null
          meeting_type?: string | null
          metadata?: Json | null
          next_actions?: Json | null
          notes?: string | null
          related_lead_id?: string | null
          scheduled_at?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "meetings_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meetings_related_lead_id_fkey"
            columns: ["related_lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      member_settings: {
        Row: {
          home_airport: string | null
          home_city: string | null
          organization_id: string
          supervisor_user_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          home_airport?: string | null
          home_city?: string | null
          organization_id: string
          supervisor_user_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          home_airport?: string | null
          home_city?: string | null
          organization_id?: string
          supervisor_user_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "member_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          created_at: string
          currency: string
          id: string
          name: string
          payer_user_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          currency?: string
          id?: string
          name: string
          payer_user_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          currency?: string
          id?: string
          name?: string
          payer_user_id?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      organizer_contacts: {
        Row: {
          edition_id: string | null
          email: string | null
          id: string
          name: string
          page: number | null
          phone: string | null
          quote: string | null
          role: string
          series_id: string | null
          source_id: string | null
          title: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          edition_id?: string | null
          email?: string | null
          id?: string
          name: string
          page?: number | null
          phone?: string | null
          quote?: string | null
          role: string
          series_id?: string | null
          source_id?: string | null
          title?: string | null
          updated_at?: string
        }
        Update: {
          edition_id?: string | null
          email?: string | null
          id?: string
          name?: string
          page?: number | null
          phone?: string | null
          quote?: string | null
          role?: string
          series_id?: string | null
          source_id?: string | null
          title?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organizer_contacts_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "atlas_missing_required"
            referencedColumns: ["edition_id"]
          },
          {
            foreignKeyName: "organizer_contacts_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "event_editions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizer_contacts_series_id_fkey"
            columns: ["series_id"]
            isOneToOne: false
            referencedRelation: "atlas_missing_required"
            referencedColumns: ["series_id"]
          },
          {
            foreignKeyName: "organizer_contacts_series_id_fkey"
            columns: ["series_id"]
            isOneToOne: false
            referencedRelation: "event_series"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizer_contacts_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      participation_attendees: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          is_demo: boolean
          name: string
          notes: string | null
          organization_id: string
          participation_id: string
          role: string
          status: string
          trip_request_id: string | null
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_demo?: boolean
          name: string
          notes?: string | null
          organization_id: string
          participation_id: string
          role?: string
          status?: string
          trip_request_id?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_demo?: boolean
          name?: string
          notes?: string | null
          organization_id?: string
          participation_id?: string
          role?: string
          status?: string
          trip_request_id?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "participation_attendees_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "participation_attendees_participation_id_fkey"
            columns: ["participation_id"]
            isOneToOne: false
            referencedRelation: "company_participations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "participation_attendees_trip_request_id_fkey"
            columns: ["trip_request_id"]
            isOneToOne: false
            referencedRelation: "trip_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      participation_costs: {
        Row: {
          amount: number
          contract_status: string | null
          created_at: string
          currency: string
          document_id: string | null
          id: string
          invoice_number: string | null
          is_demo: boolean
          item: string
          notes: string | null
          participation_id: string
          payment_status: string
          updated_at: string
          vendor: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          contract_status?: string | null
          created_at?: string
          currency?: string
          document_id?: string | null
          id?: string
          invoice_number?: string | null
          is_demo?: boolean
          item: string
          notes?: string | null
          participation_id: string
          payment_status?: string
          updated_at?: string
          vendor?: string | null
        }
        Update: {
          amount?: number
          contract_status?: string | null
          created_at?: string
          currency?: string
          document_id?: string | null
          id?: string
          invoice_number?: string | null
          is_demo?: boolean
          item?: string
          notes?: string | null
          participation_id?: string
          payment_status?: string
          updated_at?: string
          vendor?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "participation_costs_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "edition_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "participation_costs_participation_id_fkey"
            columns: ["participation_id"]
            isOneToOne: false
            referencedRelation: "company_participations"
            referencedColumns: ["id"]
          },
        ]
      }
      participation_reviews: {
        Row: {
          created_at: string
          created_by: string | null
          currency: string
          go_again: string | null
          id: string
          is_demo: boolean
          leads_captured: number | null
          meetings_held: number | null
          organization_id: string
          participation_id: string
          pipeline_minor: number | null
          rating: number | null
          summary: string | null
          to_improve: string | null
          updated_at: string
          updated_by: string | null
          went_well: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          currency?: string
          go_again?: string | null
          id?: string
          is_demo?: boolean
          leads_captured?: number | null
          meetings_held?: number | null
          organization_id: string
          participation_id: string
          pipeline_minor?: number | null
          rating?: number | null
          summary?: string | null
          to_improve?: string | null
          updated_at?: string
          updated_by?: string | null
          went_well?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          currency?: string
          go_again?: string | null
          id?: string
          is_demo?: boolean
          leads_captured?: number | null
          meetings_held?: number | null
          organization_id?: string
          participation_id?: string
          pipeline_minor?: number | null
          rating?: number | null
          summary?: string | null
          to_improve?: string | null
          updated_at?: string
          updated_by?: string | null
          went_well?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "participation_reviews_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "participation_reviews_participation_id_fkey"
            columns: ["participation_id"]
            isOneToOne: false
            referencedRelation: "company_participations"
            referencedColumns: ["id"]
          },
        ]
      }
      saved_search_results: {
        Row: {
          created_at: string
          id: string
          job_id: string
          result: NonNullable<Json>
          result_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          job_id: string
          result: NonNullable<Json>
          result_id: string
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          job_id?: string
          result?: NonNullable<Json>
          result_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "saved_search_results_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "event_search_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      sources: {
        Row: {
          content_hash: string | null
          created_at: string
          fetched_at: string | null
          id: string
          source_type: string
          storage_path: string | null
          title: string | null
          uploaded_by: string | null
          url: string | null
          visibility: string
        }
        ComputedFields: never
        Insert: {
          content_hash?: string | null
          created_at?: string
          fetched_at?: string | null
          id?: string
          source_type: string
          storage_path?: string | null
          title?: string | null
          uploaded_by?: string | null
          url?: string | null
          visibility?: string
        }
        Update: {
          content_hash?: string | null
          created_at?: string
          fetched_at?: string | null
          id?: string
          source_type?: string
          storage_path?: string | null
          title?: string | null
          uploaded_by?: string | null
          url?: string | null
          visibility?: string
        }
        Relationships: []
      }
      sponsor_packages: {
        Row: {
          benefits: string[]
          booth_size: string | null
          currency: string | null
          early_deadline: string | null
          early_price: number | null
          edition_id: string
          id: string
          name: string
          package_type: string
          page: number | null
          price: number | null
          quantity: number | null
          quote: string | null
          remaining: number | null
          sold_out: boolean | null
          sort_order: number
          source_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          benefits?: string[]
          booth_size?: string | null
          currency?: string | null
          early_deadline?: string | null
          early_price?: number | null
          edition_id: string
          id?: string
          name: string
          package_type: string
          page?: number | null
          price?: number | null
          quantity?: number | null
          quote?: string | null
          remaining?: number | null
          sold_out?: boolean | null
          sort_order?: number
          source_id?: string | null
          updated_at?: string
        }
        Update: {
          benefits?: string[]
          booth_size?: string | null
          currency?: string | null
          early_deadline?: string | null
          early_price?: number | null
          edition_id?: string
          id?: string
          name?: string
          package_type?: string
          page?: number | null
          price?: number | null
          quantity?: number | null
          quote?: string | null
          remaining?: number | null
          sold_out?: boolean | null
          sort_order?: number
          source_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sponsor_packages_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "atlas_missing_required"
            referencedColumns: ["edition_id"]
          },
          {
            foreignKeyName: "sponsor_packages_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "event_editions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sponsor_packages_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      task_checklist_items: {
        Row: {
          completed_at: string | null
          created_at: string | null
          id: string
          is_completed: boolean | null
          position: number | null
          task_id: string
          title: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string | null
          id?: string
          is_completed?: boolean | null
          position?: number | null
          task_id: string
          title: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string | null
          id?: string
          is_completed?: boolean | null
          position?: number | null
          task_id?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_checklist_items_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      task_collaborators: {
        Row: {
          created_at: string | null
          id: string
          role: string | null
          task_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          role?: string | null
          task_id: string
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          role?: string | null
          task_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_collaborators_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_collaborators_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          actual_cost: number | null
          archived_at: string | null
          assigned_to: string | null
          completed_at: string | null
          contact_person: string | null
          created_at: string | null
          description: string | null
          due_date: string | null
          estimated_cost: number | null
          event_id: string
          id: string
          is_ai_generated: boolean | null
          payment_status: string | null
          priority: string | null
          status: string | null
          title: string
          updated_at: string | null
          vendor_company: string | null
        }
        ComputedFields: never
        Insert: {
          actual_cost?: number | null
          archived_at?: string | null
          assigned_to?: string | null
          completed_at?: string | null
          contact_person?: string | null
          created_at?: string | null
          description?: string | null
          due_date?: string | null
          estimated_cost?: number | null
          event_id: string
          id?: string
          is_ai_generated?: boolean | null
          payment_status?: string | null
          priority?: string | null
          status?: string | null
          title: string
          updated_at?: string | null
          vendor_company?: string | null
        }
        Update: {
          actual_cost?: number | null
          archived_at?: string | null
          assigned_to?: string | null
          completed_at?: string | null
          contact_person?: string | null
          created_at?: string | null
          description?: string | null
          due_date?: string | null
          estimated_cost?: number | null
          event_id?: string
          id?: string
          is_ai_generated?: boolean | null
          payment_status?: string | null
          priority?: string | null
          status?: string | null
          title?: string
          updated_at?: string | null
          vendor_company?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tasks_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      ticket_types: {
        Row: {
          currency: string | null
          edition_id: string
          id: string
          includes: string | null
          name: string
          page: number | null
          price: number | null
          quote: string | null
          sales_end: string | null
          source_id: string | null
        }
        ComputedFields: never
        Insert: {
          currency?: string | null
          edition_id: string
          id?: string
          includes?: string | null
          name: string
          page?: number | null
          price?: number | null
          quote?: string | null
          sales_end?: string | null
          source_id?: string | null
        }
        Update: {
          currency?: string | null
          edition_id?: string
          id?: string
          includes?: string | null
          name?: string
          page?: number | null
          price?: number | null
          quote?: string | null
          sales_end?: string | null
          source_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ticket_types_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "atlas_missing_required"
            referencedColumns: ["edition_id"]
          },
          {
            foreignKeyName: "ticket_types_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "event_editions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ticket_types_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      travel_policies: {
        Row: {
          currency: string
          flexible_days: number
          hotel_nightly_cap_minor: number
          meal_daily_minor: number
          organization_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          currency?: string
          flexible_days?: number
          hotel_nightly_cap_minor?: number
          meal_daily_minor?: number
          organization_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          currency?: string
          flexible_days?: number
          hotel_nightly_cap_minor?: number
          meal_daily_minor?: number
          organization_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "travel_policies_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      trip_approvals: {
        Row: {
          approver_id: string | null
          currency: string
          decided_at: string
          decision: string
          id: string
          note: string | null
          organization_id: string
          over_policy: boolean
          total_minor: number | null
          trip_request_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          approver_id?: string | null
          currency: string
          decided_at?: string
          decision: string
          id?: string
          note?: string | null
          organization_id: string
          over_policy: boolean
          total_minor?: number | null
          trip_request_id: string
          version: number
        }
        Update: {
          approver_id?: string | null
          currency?: string
          decided_at?: string
          decision?: string
          id?: string
          note?: string | null
          organization_id?: string
          over_policy?: boolean
          total_minor?: number | null
          trip_request_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "trip_approvals_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trip_approvals_trip_request_id_fkey"
            columns: ["trip_request_id"]
            isOneToOne: false
            referencedRelation: "trip_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      trip_request_items: {
        Row: {
          actual_minor: number | null
          amount_minor: number | null
          booked_at: string | null
          booked_by: string | null
          booking_note: string | null
          booking_status: string
          confirmation_ref: string | null
          created_at: string
          currency: string
          details: NonNullable<Json>
          hotel_id: string | null
          id: string
          kind: string
          label: string
          occupants: number
          organization_id: string
          paid_at: string | null
          quantity: number
          sort_order: number
          ticket_type_id: string | null
          trip_request_id: string
          unit_minor: number | null
          updated_at: string
          url: string | null
          uses_included_pass: boolean
        }
        ComputedFields: never
        Insert: {
          actual_minor?: number | null
          amount_minor?: number | null
          booked_at?: string | null
          booked_by?: string | null
          booking_note?: string | null
          booking_status?: string
          confirmation_ref?: string | null
          created_at?: string
          currency?: string
          details?: NonNullable<Json>
          hotel_id?: string | null
          id?: string
          kind: string
          label: string
          occupants?: number
          organization_id: string
          paid_at?: string | null
          quantity?: number
          sort_order?: number
          ticket_type_id?: string | null
          trip_request_id: string
          unit_minor?: number | null
          updated_at?: string
          url?: string | null
          uses_included_pass?: boolean
        }
        Update: {
          actual_minor?: number | null
          amount_minor?: number | null
          booked_at?: string | null
          booked_by?: string | null
          booking_note?: string | null
          booking_status?: string
          confirmation_ref?: string | null
          created_at?: string
          currency?: string
          details?: NonNullable<Json>
          hotel_id?: string | null
          id?: string
          kind?: string
          label?: string
          occupants?: number
          organization_id?: string
          paid_at?: string | null
          quantity?: number
          sort_order?: number
          ticket_type_id?: string | null
          trip_request_id?: string
          unit_minor?: number | null
          updated_at?: string
          url?: string | null
          uses_included_pass?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "trip_request_items_hotel_id_fkey"
            columns: ["hotel_id"]
            isOneToOne: false
            referencedRelation: "edition_hotels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trip_request_items_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trip_request_items_ticket_type_id_fkey"
            columns: ["ticket_type_id"]
            isOneToOne: false
            referencedRelation: "ticket_types"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trip_request_items_trip_request_id_fkey"
            columns: ["trip_request_id"]
            isOneToOne: false
            referencedRelation: "trip_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      trip_requests: {
        Row: {
          approver_id: string | null
          created_at: string
          created_by: string | null
          currency: string
          date_reason: string | null
          decided_at: string | null
          decision_note: string | null
          depart_on: string | null
          edition_id: string
          event_id: string | null
          id: string
          notes: string | null
          organization_id: string
          origin_airport: string | null
          origin_city: string | null
          over_policy: boolean
          over_policy_reason: string | null
          purpose: string
          return_on: string | null
          status: string
          submitted_at: string | null
          total_minor: number | null
          traveler_id: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          approver_id?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string
          date_reason?: string | null
          decided_at?: string | null
          decision_note?: string | null
          depart_on?: string | null
          edition_id: string
          event_id?: string | null
          id?: string
          notes?: string | null
          organization_id: string
          origin_airport?: string | null
          origin_city?: string | null
          over_policy?: boolean
          over_policy_reason?: string | null
          purpose?: string
          return_on?: string | null
          status?: string
          submitted_at?: string | null
          total_minor?: number | null
          traveler_id?: string
          updated_at?: string
          version?: number
        }
        Update: {
          approver_id?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string
          date_reason?: string | null
          decided_at?: string | null
          decision_note?: string | null
          depart_on?: string | null
          edition_id?: string
          event_id?: string | null
          id?: string
          notes?: string | null
          organization_id?: string
          origin_airport?: string | null
          origin_city?: string | null
          over_policy?: boolean
          over_policy_reason?: string | null
          purpose?: string
          return_on?: string | null
          status?: string
          submitted_at?: string | null
          total_minor?: number | null
          traveler_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "trip_requests_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "atlas_missing_required"
            referencedColumns: ["edition_id"]
          },
          {
            foreignKeyName: "trip_requests_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "event_editions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trip_requests_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trip_requests_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      users: {
        Row: {
          created_at: string | null
          email: string
          id: string
          name: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          email: string
          id?: string
          name?: string | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          email?: string
          id?: string
          name?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      atlas_missing_required: {
        Row: {
          edition_id: string | null
          missing: string[] | null
          name: string | null
          series_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      apply_atlas_document: {
        Args: { p: Json; p_document: string }
        Returns: undefined
      }
      approve_discovery_item: {
        Args: { p_id: string; p_payload: Json; p_tasks?: Json }
        Returns: string
      }
      atlas_crawl_eligible: {
        Args: {
          e: Omit<
            Database["public"]["Tables"]["event_editions"]["Row"],
            Database["public"]["Tables"]["event_editions"]["ComputedFields"]
          >
          site: string
        }
        Returns: boolean
      }
      can_see_trip: {
        Args: {
          p_approver: string
          p_org: string
          p_status: string
          p_traveler: string
        }
        Returns: boolean
      }
      cancel_event_search: { Args: { p_id: string }; Returns: boolean }
      cancel_trip_request: {
        Args: { p_note?: string; p_trip: string }
        Returns: undefined
      }
      claim_atlas_crawl: {
        Args: { p_limit?: number }
        Returns: {
          crawl_pages: Json
          date_precision: string
          edition_id: string
          edition_name: string
          end_date: string
          start_date: string
          url: string
          year: number
        }[]
      }
      claim_atlas_crawl_one: {
        Args: { p_edition: string }
        Returns: {
          crawl_pages: Json
          date_precision: string
          edition_id: string
          edition_name: string
          end_date: string
          start_date: string
          url: string
          year: number
        }[]
      }
      claim_event_search: {
        Args: { p_environment: string; p_id?: string }
        Returns: {
          attempts: number
          candidates: NonNullable<Json>
          counts: NonNullable<Json>
          created_at: string
          criteria: NonNullable<Json>
          environment: string
          error: string | null
          id: string
          lease_token: string | null
          lease_until: string | null
          queries: NonNullable<Json>
          results: NonNullable<Json>
          stage: string
          status: string
          updated_at: string
          user_id: string
          warnings: NonNullable<Json>
        }[]
        SetofOptions: {
          from: "*"
          to: "event_search_jobs"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      consume_ai_request: { Args: Record<PropertyKey, never>; Returns: boolean }
      create_event_search: {
        Args: { p_criteria: Json; p_environment: string }
        Returns: string
      }
      current_org_id: { Args: Record<PropertyKey, never>; Returns: string }
      decide_trip_request: {
        Args: {
          p_decision: string
          p_note?: string
          p_trip: string
          p_version: number
        }
        Returns: undefined
      }
      delete_events_atomic: { Args: { event_ids: string[] }; Returns: number }
      get_shared_event: { Args: { token: string }; Returns: Json }
      host_of: { Args: { url: string }; Returns: string }
      import_event_search: {
        Args: {
          p_job: string
          p_queue: boolean
          p_result: string
          p_tasks?: Json
        }
        Returns: Json
      }
      internal_duplicate_email_template: {
        Args: { p_new_name?: string; p_template_id: string }
        Returns: string
      }
      is_eventra_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_eventra_member: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_org_admin: { Args: { p_org: string }; Returns: boolean }
      is_org_payer: { Args: { p_org: string }; Returns: boolean }
      link_event_to_library: { Args: { p_event: string }; Returns: string }
      list_org_members: {
        Args: Record<PropertyKey, never>
        Returns: {
          email: string
          home_airport: string
          home_city: string
          name: string
          role: string
          supervisor_user_id: string
          user_id: string
        }[]
      }
      mark_lead_sent: {
        Args: { lead_id: string; subject: string }
        Returns: undefined
      }
      record_trip_booking: {
        Args: {
          p_actual_minor?: number
          p_confirmation?: string
          p_item: string
          p_note?: string
          p_status: string
        }
        Returns: string
      }
      retry_event_search: { Args: { p_id: string }; Returns: boolean }
      review_atlas_change: {
        Args: { p_accept: boolean; p_change: string }
        Returns: undefined
      }
      rpc_duplicate_email_template: {
        Args: { p_new_name?: string; p_template_id: string }
        Returns: string
      }
      save_email_template: {
        Args: { payload: Json }
        Returns: {
          category: Database["public"]["Enums"]["email_template_category"]
          created_at: string
          created_by: string | null
          deleted_at: string | null
          forbidden_claims: string[]
          goal: Database["public"]["Enums"]["email_template_goal"]
          id: string
          is_system: boolean
          language: Database["public"]["Enums"]["email_template_language"]
          max_words: number | null
          name: string
          notes: string | null
          personas: string[]
          status: Database["public"]["Enums"]["email_template_status"]
          tone: Database["public"]["Enums"]["email_template_tone"]
          updated_at: string
          updated_by: string | null
          usage_count: number
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "email_templates"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      soft_delete_email_template: {
        Args: { template_id: string }
        Returns: boolean
      }
      submit_trip_request: {
        Args: { p_over_policy_reason?: string; p_trip: string }
        Returns: Json
      }
      trip_workflow_call: { Args: Record<PropertyKey, never>; Returns: boolean }
      withdraw_trip_request: { Args: { p_trip: string }; Returns: undefined }
    }
    Enums: {
      email_block_type:
        | "opening"
        | "event_context"
        | "value_prop"
        | "proof"
        | "cta"
        | "signature"
      email_cta_type: "book_call" | "reply" | "download" | "visit_page"
      email_template_category: "follow_up" | "warm_up" | "product_info"
      email_template_goal:
        | "book_meeting"
        | "share_info"
        | "reengage"
        | "qualify"
      email_template_language: "en" | "zh" | "bilingual"
      email_template_status: "active" | "disabled" | "archived"
      email_template_tone: "professional" | "friendly" | "concise" | "technical"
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
    Enums: {
      email_block_type: [
        "opening",
        "event_context",
        "value_prop",
        "proof",
        "cta",
        "signature",
      ],
      email_cta_type: ["book_call", "reply", "download", "visit_page"],
      email_template_category: ["follow_up", "warm_up", "product_info"],
      email_template_goal: [
        "book_meeting",
        "share_info",
        "reengage",
        "qualify",
      ],
      email_template_language: ["en", "zh", "bilingual"],
      email_template_status: ["active", "disabled", "archived"],
      email_template_tone: ["professional", "friendly", "concise", "technical"],
    },
  },
} as const
