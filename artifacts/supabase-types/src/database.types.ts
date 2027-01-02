export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      graphql: {
        Args: {
          extensions?: Json;
          operationName?: string;
          query?: string;
          variables?: Json;
        };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  public: {
    Tables: {
      admin_inbox_seen: {
        Row: {
          seen_at: string;
          store_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          seen_at: string;
          store_id?: string;
          user_id: string;
        };
        Update: {
          seen_at?: string;
          store_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "admin_inbox_seen_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "admin_inbox_seen_user_id_fkey";
            columns: ["store_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      assembly_batches: {
        Row: {
          assignee_id: string | null;
          batch_number: string;
          box_product_id: string;
          box_variant_id: string;
          closed_at: string | null;
          closed_by: string | null;
          confirmed: number;
          created_at: string;
          created_by: string;
          id: string;
          lost: number;
          note: string | null;
          planned: number;
          ready_by: string | null;
          status: string;
          store_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          assignee_id?: string | null;
          batch_number: string;
          box_product_id: string;
          box_variant_id: string;
          closed_at?: string | null;
          closed_by?: string | null;
          confirmed?: number;
          created_at?: string;
          created_by: string;
          id?: string;
          lost?: number;
          note?: string | null;
          planned: number;
          ready_by?: string | null;
          status?: string;
          store_id?: string;
          updated_at?: string;
        };
        Update: {
          assignee_id?: string | null;
          batch_number?: string;
          box_product_id?: string;
          box_variant_id?: string;
          closed_at?: string | null;
          closed_by?: string | null;
          confirmed?: number;
          created_at?: string;
          created_by?: string;
          id?: string;
          lost?: number;
          note?: string | null;
          planned?: number;
          ready_by?: string | null;
          status?: string;
          store_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "assembly_batches_assignee_fkey";
            columns: ["store_id", "assignee_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "assembly_batches_box_fkey";
            columns: ["store_id", "box_product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "assembly_batches_box_variant_fkey";
            columns: ["store_id", "box_variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "assembly_batches_closed_by_fkey";
            columns: ["store_id", "closed_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "assembly_batches_created_by_fkey";
            columns: ["store_id", "created_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "assembly_batches_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      assembly_breaks: {
        Row: {
          actor_id: string;
          box_cost_out: number;
          box_product_id: string;
          boxes: number;
          created_at: string;
          id: string;
          loss: number;
          note: string | null;
          parts_value_in: number;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          box_cost_out: number;
          box_product_id: string;
          boxes: number;
          created_at?: string;
          id?: string;
          loss: number;
          note?: string | null;
          parts_value_in: number;
          store_id?: string;
        };
        Update: {
          actor_id?: string;
          box_cost_out?: number;
          box_product_id?: string;
          boxes?: number;
          created_at?: string;
          id?: string;
          loss?: number;
          note?: string | null;
          parts_value_in?: number;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "assembly_breaks_actor_fkey";
            columns: ["store_id", "actor_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "assembly_breaks_box_fkey";
            columns: ["store_id", "box_product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "assembly_breaks_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      assembly_confirms: {
        Row: {
          actor_id: string;
          batch_id: string;
          boxes: number;
          created_at: string;
          id: string;
          idempotency_key: string;
          store_id: string;
          unit_cost: number;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          batch_id: string;
          boxes: number;
          created_at?: string;
          id?: string;
          idempotency_key: string;
          store_id?: string;
          unit_cost: number;
        };
        Update: {
          actor_id?: string;
          batch_id?: string;
          boxes?: number;
          created_at?: string;
          id?: string;
          idempotency_key?: string;
          store_id?: string;
          unit_cost?: number;
        };
        Relationships: [
          {
            foreignKeyName: "assembly_confirms_actor_fkey";
            columns: ["store_id", "actor_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "assembly_confirms_batch_fkey";
            columns: ["store_id", "batch_id"];
            isOneToOne: false;
            referencedRelation: "assembly_batches";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "assembly_confirms_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      assembly_losses: {
        Row: {
          actor_id: string;
          batch_id: string;
          created_at: string;
          id: string;
          note: string | null;
          quantity: number;
          store_id: string;
          variant_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          batch_id: string;
          created_at?: string;
          id?: string;
          note?: string | null;
          quantity: number;
          store_id?: string;
          variant_id: string;
        };
        Update: {
          actor_id?: string;
          batch_id?: string;
          created_at?: string;
          id?: string;
          note?: string | null;
          quantity?: number;
          store_id?: string;
          variant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "assembly_losses_actor_fkey";
            columns: ["store_id", "actor_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "assembly_losses_batch_fkey";
            columns: ["store_id", "batch_id"];
            isOneToOne: false;
            referencedRelation: "assembly_batches";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "assembly_losses_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "assembly_losses_variant_fkey";
            columns: ["store_id", "variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      audit_log: {
        Row: {
          action: string;
          actor_id: string | null;
          actor_name: string | null;
          changes: NonNullable<Json>;
          created_at: string;
          entity: string;
          entity_id: string | null;
          id: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          actor_name?: string | null;
          changes?: NonNullable<Json>;
          created_at?: string;
          entity: string;
          entity_id?: string | null;
          id?: string;
          store_id?: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          actor_name?: string | null;
          changes?: NonNullable<Json>;
          created_at?: string;
          entity?: string;
          entity_id?: string | null;
          id?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "audit_log_actor_id_fkey";
            columns: ["store_id", "actor_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "audit_log_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      auth_events: {
        Row: {
          actor_id: string | null;
          created_at: string;
          event: string;
          id: number;
          ip: string | null;
          store_id: string;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          actor_id?: string | null;
          created_at?: string;
          event: string;
          id?: number;
          ip?: string | null;
          store_id: string;
          user_id?: string | null;
        };
        Update: {
          actor_id?: string | null;
          created_at?: string;
          event?: string;
          id?: number;
          ip?: string | null;
          store_id?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "auth_events_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      auth_ip_blocks: {
        Row: {
          blocked_at: string;
          codes_24h: number;
          id: number;
          ip: string;
          store_id: string;
          unblocked_at: string | null;
          unblocked_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          blocked_at?: string;
          codes_24h: number;
          id?: number;
          ip: string;
          store_id: string;
          unblocked_at?: string | null;
          unblocked_by?: string | null;
        };
        Update: {
          blocked_at?: string;
          codes_24h?: number;
          id?: number;
          ip?: string;
          store_id?: string;
          unblocked_at?: string | null;
          unblocked_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "auth_ip_blocks_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      banners: {
        Row: {
          active: boolean;
          created_at: string;
          cta_text: string | null;
          cta_url: string | null;
          id: string;
          image_url: string | null;
          sort_order: number;
          store_id: string;
          subtitle: string | null;
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          created_at?: string;
          cta_text?: string | null;
          cta_url?: string | null;
          id?: string;
          image_url?: string | null;
          sort_order?: number;
          store_id?: string;
          subtitle?: string | null;
          title: string;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          created_at?: string;
          cta_text?: string | null;
          cta_url?: string | null;
          id?: string;
          image_url?: string | null;
          sort_order?: number;
          store_id?: string;
          subtitle?: string | null;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "banners_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      brand_entries: {
        Row: {
          created_at: string;
          id: string;
          is_active: boolean;
          logo_url: string;
          name: string;
          sort_order: number;
          store_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          is_active?: boolean;
          logo_url: string;
          name: string;
          sort_order?: number;
          store_id?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          is_active?: boolean;
          logo_url?: string;
          name?: string;
          sort_order?: number;
          store_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "brand_entries_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      bundle_lines: {
        Row: {
          bundle_id: string;
          quantity: number;
          store_id: string;
          variant_id: string;
        };
        ComputedFields: never;
        Insert: {
          bundle_id: string;
          quantity: number;
          store_id?: string;
          variant_id: string;
        };
        Update: {
          bundle_id?: string;
          quantity?: number;
          store_id?: string;
          variant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bundle_lines_bundle_id_fkey";
            columns: ["store_id", "bundle_id"];
            isOneToOne: false;
            referencedRelation: "bundles";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "bundle_lines_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bundle_lines_variant_id_fkey";
            columns: ["store_id", "variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      bundle_parts: {
        Row: {
          box_product_id: string;
          created_at: string;
          line_no: number;
          quantity: number;
          returnable: boolean;
          store_id: string;
          variant_id: string;
        };
        ComputedFields: never;
        Insert: {
          box_product_id: string;
          created_at?: string;
          line_no: number;
          quantity: number;
          returnable?: boolean;
          store_id?: string;
          variant_id: string;
        };
        Update: {
          box_product_id?: string;
          created_at?: string;
          line_no?: number;
          quantity?: number;
          returnable?: boolean;
          store_id?: string;
          variant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bundle_parts_box_fkey";
            columns: ["store_id", "box_product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "bundle_parts_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bundle_parts_variant_fkey";
            columns: ["store_id", "variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      bundles: {
        Row: {
          bundle_price: number | null;
          created_at: string;
          created_by: string;
          id: string;
          is_active: boolean;
          name: string;
          store_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          bundle_price?: number | null;
          created_at?: string;
          created_by: string;
          id?: string;
          is_active?: boolean;
          name: string;
          store_id?: string;
          updated_at?: string;
        };
        Update: {
          bundle_price?: number | null;
          created_at?: string;
          created_by?: string;
          id?: string;
          is_active?: boolean;
          name?: string;
          store_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bundles_created_by_fkey";
            columns: ["store_id", "created_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "bundles_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      cart_items: {
        Row: {
          created_at: string;
          id: string;
          product_id: string;
          quantity: number;
          session_id: string | null;
          store_id: string;
          updated_at: string;
          user_id: string | null;
          variant_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          product_id: string;
          quantity?: number;
          session_id?: string | null;
          store_id?: string;
          updated_at?: string;
          user_id?: string | null;
          variant_id?: string | null;
        };
        Update: {
          created_at?: string;
          id?: string;
          product_id?: string;
          quantity?: number;
          session_id?: string | null;
          store_id?: string;
          updated_at?: string;
          user_id?: string | null;
          variant_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "cart_items_product_id_fkey";
            columns: ["store_id", "product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "cart_items_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "cart_items_user_id_fkey";
            columns: ["store_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "cart_items_variant_id_fkey";
            columns: ["store_id", "variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      cash_closes: {
        Row: {
          approval_note: string | null;
          approved_at: string | null;
          approved_by: string | null;
          closed_at: string;
          closed_by: string;
          count_id: string | null;
          counted_amount: number;
          difference: number;
          expected_amount: number;
          first_difference: number | null;
          id: string;
          kept_amount: number;
          kind: string;
          needs_owner: boolean;
          opening_amount: number;
          prev_close_id: string | null;
          reason: string | null;
          store_id: string;
          taken_by: string | null;
          taken_out_amount: number;
          totals: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          approval_note?: string | null;
          approved_at?: string | null;
          approved_by?: string | null;
          closed_at?: string;
          closed_by: string;
          count_id?: string | null;
          counted_amount: number;
          difference: number;
          expected_amount: number;
          first_difference?: number | null;
          id?: string;
          kept_amount: number;
          kind: string;
          needs_owner?: boolean;
          opening_amount: number;
          prev_close_id?: string | null;
          reason?: string | null;
          store_id?: string;
          taken_by?: string | null;
          taken_out_amount: number;
          totals: NonNullable<Json>;
        };
        Update: {
          approval_note?: string | null;
          approved_at?: string | null;
          approved_by?: string | null;
          closed_at?: string;
          closed_by?: string;
          count_id?: string | null;
          counted_amount?: number;
          difference?: number;
          expected_amount?: number;
          first_difference?: number | null;
          id?: string;
          kept_amount?: number;
          kind?: string;
          needs_owner?: boolean;
          opening_amount?: number;
          prev_close_id?: string | null;
          reason?: string | null;
          store_id?: string;
          taken_by?: string | null;
          taken_out_amount?: number;
          totals?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: "cash_closes_approved_by_fkey";
            columns: ["store_id", "approved_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "cash_closes_closed_by_fkey";
            columns: ["store_id", "closed_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "cash_closes_prev_close_id_fkey";
            columns: ["store_id", "prev_close_id"];
            isOneToOne: false;
            referencedRelation: "cash_closes";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "cash_closes_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "cash_closes_taken_by_fkey";
            columns: ["store_id", "taken_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      cash_counts: {
        Row: {
          counted_amount: number;
          counted_by: string;
          counts: NonNullable<Json>;
          created_at: string;
          expected_amount: number;
          id: string;
          period_close_id: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          counted_amount: number;
          counted_by: string;
          counts: NonNullable<Json>;
          created_at?: string;
          expected_amount: number;
          id?: string;
          period_close_id: string;
          store_id?: string;
        };
        Update: {
          counted_amount?: number;
          counted_by?: string;
          counts?: NonNullable<Json>;
          created_at?: string;
          expected_amount?: number;
          id?: string;
          period_close_id?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "cash_counts_counted_by_fkey";
            columns: ["store_id", "counted_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "cash_counts_period_close_id_fkey";
            columns: ["store_id", "period_close_id"];
            isOneToOne: false;
            referencedRelation: "cash_closes";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "cash_counts_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      cash_movements: {
        Row: {
          actor_id: string;
          amount: number;
          client_key: string | null;
          created_at: string;
          id: string;
          kind: string;
          person_id: string | null;
          reason: string;
          reservation_id: string | null;
          reverses_id: string | null;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          amount: number;
          client_key?: string | null;
          created_at?: string;
          id?: string;
          kind: string;
          person_id?: string | null;
          reason: string;
          reservation_id?: string | null;
          reverses_id?: string | null;
          store_id?: string;
        };
        Update: {
          actor_id?: string;
          amount?: number;
          client_key?: string | null;
          created_at?: string;
          id?: string;
          kind?: string;
          person_id?: string | null;
          reason?: string;
          reservation_id?: string | null;
          reverses_id?: string | null;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "cash_movements_actor_id_fkey";
            columns: ["store_id", "actor_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "cash_movements_person_id_fkey";
            columns: ["store_id", "person_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "cash_movements_reservation_id_fkey";
            columns: ["store_id", "reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "cash_movements_reservation_id_fkey";
            columns: ["store_id", "reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations_view";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "cash_movements_reverses_id_fkey";
            columns: ["store_id", "reverses_id"];
            isOneToOne: false;
            referencedRelation: "cash_movements";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "cash_movements_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      categories: {
        Row: {
          created_at: string;
          icon_url: string | null;
          id: string;
          is_active: boolean;
          parent_id: string | null;
          position: number;
          previous_slugs: string[];
          slug: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          icon_url?: string | null;
          id?: string;
          is_active?: boolean;
          parent_id?: string | null;
          position?: number;
          previous_slugs?: string[];
          slug: string;
          store_id?: string;
        };
        Update: {
          created_at?: string;
          icon_url?: string | null;
          id?: string;
          is_active?: boolean;
          parent_id?: string | null;
          position?: number;
          previous_slugs?: string[];
          slug?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "categories_parent_id_fkey";
            columns: ["store_id", "parent_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "categories_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      category_translations: {
        Row: {
          category_id: string;
          id: string;
          lang_code: string;
          store_id: string;
          title: string;
        };
        ComputedFields: never;
        Insert: {
          category_id: string;
          id?: string;
          lang_code: string;
          store_id?: string;
          title: string;
        };
        Update: {
          category_id?: string;
          id?: string;
          lang_code?: string;
          store_id?: string;
          title?: string;
        };
        Relationships: [
          {
            foreignKeyName: "category_translations_category_id_fkey";
            columns: ["store_id", "category_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "category_translations_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      comments: {
        Row: {
          approved: boolean;
          content: string;
          created_at: string;
          id: string;
          moderated_at: string | null;
          moderated_by: string | null;
          product_id: string;
          rating: number | null;
          store_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          approved?: boolean;
          content: string;
          created_at?: string;
          id?: string;
          moderated_at?: string | null;
          moderated_by?: string | null;
          product_id: string;
          rating?: number | null;
          store_id?: string;
          user_id: string;
        };
        Update: {
          approved?: boolean;
          content?: string;
          created_at?: string;
          id?: string;
          moderated_at?: string | null;
          moderated_by?: string | null;
          product_id?: string;
          rating?: number | null;
          store_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "comments_product_id_fkey";
            columns: ["store_id", "product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "comments_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "comments_user_id_fkey";
            columns: ["store_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      counter_customers: {
        Row: {
          created_at: string;
          created_by: string;
          debt_limit: number | null;
          id: string;
          name: string;
          phone: string;
          store_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by: string;
          debt_limit?: number | null;
          id?: string;
          name: string;
          phone: string;
          store_id?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          debt_limit?: number | null;
          id?: string;
          name?: string;
          phone?: string;
          store_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "counter_customers_created_by_fkey";
            columns: ["store_id", "created_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "counter_customers_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      counter_debt_entries: {
        Row: {
          actor_id: string;
          amount: number;
          client_key: string | null;
          created_at: string;
          customer_id: string;
          id: string;
          kind: string;
          method: string | null;
          reason: string | null;
          return_id: string | null;
          reverses_entry_id: string | null;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          amount: number;
          client_key?: string | null;
          created_at?: string;
          customer_id: string;
          id?: string;
          kind: string;
          method?: string | null;
          reason?: string | null;
          return_id?: string | null;
          reverses_entry_id?: string | null;
          store_id?: string;
        };
        Update: {
          actor_id?: string;
          amount?: number;
          client_key?: string | null;
          created_at?: string;
          customer_id?: string;
          id?: string;
          kind?: string;
          method?: string | null;
          reason?: string | null;
          return_id?: string | null;
          reverses_entry_id?: string | null;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "counter_debt_entries_actor_id_fkey";
            columns: ["store_id", "actor_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "counter_debt_entries_customer_id_fkey";
            columns: ["store_id", "customer_id"];
            isOneToOne: false;
            referencedRelation: "counter_customers";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "counter_debt_entries_return_id_fkey";
            columns: ["store_id", "return_id"];
            isOneToOne: false;
            referencedRelation: "customer_returns";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "counter_debt_entries_reverses_entry_id_fkey";
            columns: ["store_id", "reverses_entry_id"];
            isOneToOne: false;
            referencedRelation: "counter_debt_entries";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "counter_debt_entries_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      counter_favorites: {
        Row: {
          created_at: string;
          product_id: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          product_id: string;
          store_id?: string;
        };
        Update: {
          created_at?: string;
          product_id?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "counter_favorites_product_fkey";
            columns: ["store_id", "product_id"];
            isOneToOne: true;
            referencedRelation: "products";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "counter_favorites_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      counter_sale_line_costs: {
        Row: {
          created_at: string;
          line_no: number;
          sale_id: string;
          store_id: string;
          unit_cost: number | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          line_no: number;
          sale_id: string;
          store_id?: string;
          unit_cost?: number | null;
        };
        Update: {
          created_at?: string;
          line_no?: number;
          sale_id?: string;
          store_id?: string;
          unit_cost?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "counter_sale_line_costs_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "counter_sale_line_costs_store_id_sale_id_line_no_fkey";
            columns: ["store_id", "sale_id", "line_no"];
            isOneToOne: false;
            referencedRelation: "counter_sale_lines";
            referencedColumns: ["store_id", "sale_id", "line_no"];
          },
        ];
      };
      counter_sale_lines: {
        Row: {
          bundle_id: string | null;
          charged_unit_price: number;
          discount_type: string | null;
          discount_value: number | null;
          line_discount: number;
          line_no: number;
          list_unit_price: number;
          net_line_total: number;
          posted_after_count: boolean;
          price_mismatch: boolean;
          quantity: number;
          reservation_override: boolean;
          sale_id: string;
          store_id: string;
          variant_id: string;
        };
        ComputedFields: never;
        Insert: {
          bundle_id?: string | null;
          charged_unit_price: number;
          discount_type?: string | null;
          discount_value?: number | null;
          line_discount?: number;
          line_no: number;
          list_unit_price: number;
          net_line_total: number;
          posted_after_count?: boolean;
          price_mismatch?: boolean;
          quantity: number;
          reservation_override?: boolean;
          sale_id: string;
          store_id?: string;
          variant_id: string;
        };
        Update: {
          bundle_id?: string | null;
          charged_unit_price?: number;
          discount_type?: string | null;
          discount_value?: number | null;
          line_discount?: number;
          line_no?: number;
          list_unit_price?: number;
          net_line_total?: number;
          posted_after_count?: boolean;
          price_mismatch?: boolean;
          quantity?: number;
          reservation_override?: boolean;
          sale_id?: string;
          store_id?: string;
          variant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "counter_sale_lines_bundle_id_fkey";
            columns: ["store_id", "bundle_id"];
            isOneToOne: false;
            referencedRelation: "bundles";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "counter_sale_lines_sale_id_fkey";
            columns: ["store_id", "sale_id"];
            isOneToOne: false;
            referencedRelation: "counter_sales";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "counter_sale_lines_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "counter_sale_lines_variant_id_fkey";
            columns: ["store_id", "variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      counter_sale_payments: {
        Row: {
          amount: number;
          created_at: string;
          method: string;
          sale_id: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          created_at?: string;
          method: string;
          sale_id: string;
          store_id?: string;
        };
        Update: {
          amount?: number;
          created_at?: string;
          method?: string;
          sale_id?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "counter_sale_payments_method_fkey";
            columns: ["store_id", "method"];
            isOneToOne: false;
            referencedRelation: "payment_methods";
            referencedColumns: ["store_id", "code"];
          },
          {
            foreignKeyName: "counter_sale_payments_sale_id_fkey";
            columns: ["store_id", "sale_id"];
            isOneToOne: false;
            referencedRelation: "counter_sales";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "counter_sale_payments_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      counter_sales: {
        Row: {
          approval_reasons: string[] | null;
          bundle_discount: number;
          cashier_id: string;
          created_at: string;
          customer_id: string | null;
          deposit_amount: number;
          displayed_total: number;
          id: string;
          needs_owner_reason: string | null;
          note: string | null;
          owner_discount: number;
          payload_hash: string;
          payment_method: string;
          posted_by: string;
          posting_date: string;
          resolved_at: string | null;
          resolved_by: string | null;
          sale_number: number;
          seller_id: string;
          sold_at: string;
          status: string;
          store_id: string;
          total_amount: number;
          total_mismatch: boolean;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          approval_reasons?: string[] | null;
          bundle_discount?: number;
          cashier_id: string;
          created_at?: string;
          customer_id?: string | null;
          deposit_amount?: number;
          displayed_total: number;
          id: string;
          needs_owner_reason?: string | null;
          note?: string | null;
          owner_discount?: number;
          payload_hash: string;
          payment_method: string;
          posted_by: string;
          posting_date: string;
          resolved_at?: string | null;
          resolved_by?: string | null;
          sale_number?: number;
          seller_id?: string;
          sold_at: string;
          status: string;
          store_id?: string;
          total_amount: number;
          total_mismatch?: boolean;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
        };
        Update: {
          approval_reasons?: string[] | null;
          bundle_discount?: number;
          cashier_id?: string;
          created_at?: string;
          customer_id?: string | null;
          deposit_amount?: number;
          displayed_total?: number;
          id?: string;
          needs_owner_reason?: string | null;
          note?: string | null;
          owner_discount?: number;
          payload_hash?: string;
          payment_method?: string;
          posted_by?: string;
          posting_date?: string;
          resolved_at?: string | null;
          resolved_by?: string | null;
          sale_number?: number;
          seller_id?: string;
          sold_at?: string;
          status?: string;
          store_id?: string;
          total_amount?: number;
          total_mismatch?: boolean;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "counter_sales_cashier_id_fkey";
            columns: ["store_id", "cashier_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "counter_sales_customer_id_fkey";
            columns: ["store_id", "customer_id"];
            isOneToOne: false;
            referencedRelation: "counter_customers";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "counter_sales_posted_by_fkey";
            columns: ["store_id", "posted_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "counter_sales_resolved_by_fkey";
            columns: ["store_id", "resolved_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "counter_sales_seller_id_fkey";
            columns: ["store_id", "seller_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "counter_sales_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "counter_sales_voided_by_fkey";
            columns: ["store_id", "voided_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      counter_settings: {
        Row: {
          above_list_max_pct: number | null;
          allow_above_list: boolean;
          allow_zero_price_sale: boolean;
          card_to_card_label: string | null;
          courier_debt_limit: number;
          debt_cap_amount: number;
          debt_cap_enabled: boolean;
          debt_default_limit: number;
          debt_overdue_days: number;
          discount_limit_pct: number;
          store_id: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          above_list_max_pct?: number | null;
          allow_above_list?: boolean;
          allow_zero_price_sale?: boolean;
          card_to_card_label?: string | null;
          courier_debt_limit?: number;
          debt_cap_amount?: number;
          debt_cap_enabled?: boolean;
          debt_default_limit?: number;
          debt_overdue_days?: number;
          discount_limit_pct?: number;
          store_id?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          above_list_max_pct?: number | null;
          allow_above_list?: boolean;
          allow_zero_price_sale?: boolean;
          card_to_card_label?: string | null;
          courier_debt_limit?: number;
          debt_cap_amount?: number;
          debt_cap_enabled?: boolean;
          debt_default_limit?: number;
          debt_overdue_days?: number;
          discount_limit_pct?: number;
          store_id?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "counter_settings_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: true;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "counter_settings_updated_by_fkey";
            columns: ["store_id", "updated_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      coupon_usages: {
        Row: {
          coupon_id: string;
          created_at: string;
          id: string;
          order_id: string;
          store_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          coupon_id: string;
          created_at?: string;
          id?: string;
          order_id: string;
          store_id?: string;
          user_id: string;
        };
        Update: {
          coupon_id?: string;
          created_at?: string;
          id?: string;
          order_id?: string;
          store_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "coupon_usages_coupon_id_fkey";
            columns: ["store_id", "coupon_id"];
            isOneToOne: false;
            referencedRelation: "coupons";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "coupon_usages_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "coupon_usages_user_id_fkey";
            columns: ["store_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      coupons: {
        Row: {
          code: string;
          created_at: string;
          description: string | null;
          discount_type: string;
          discount_value: number;
          expires_at: string | null;
          id: string;
          is_active: boolean;
          max_uses: number | null;
          max_uses_per_user: number | null;
          min_order_amount: number | null;
          scope: string;
          scope_ids: string[] | null;
          starts_at: string | null;
          store_id: string;
          used_count: number;
        };
        ComputedFields: never;
        Insert: {
          code: string;
          created_at?: string;
          description?: string | null;
          discount_type: string;
          discount_value: number;
          expires_at?: string | null;
          id?: string;
          is_active?: boolean;
          max_uses?: number | null;
          max_uses_per_user?: number | null;
          min_order_amount?: number | null;
          scope?: string;
          scope_ids?: string[] | null;
          starts_at?: string | null;
          store_id?: string;
          used_count?: number;
        };
        Update: {
          code?: string;
          created_at?: string;
          description?: string | null;
          discount_type?: string;
          discount_value?: number;
          expires_at?: string | null;
          id?: string;
          is_active?: boolean;
          max_uses?: number | null;
          max_uses_per_user?: number | null;
          min_order_amount?: number | null;
          scope?: string;
          scope_ids?: string[] | null;
          starts_at?: string | null;
          store_id?: string;
          used_count?: number;
        };
        Relationships: [
          {
            foreignKeyName: "coupons_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      courier_debt_writeoffs: {
        Row: {
          actor_id: string;
          amount: number;
          courier_id: string;
          created_at: string;
          id: string;
          reason: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          amount: number;
          courier_id: string;
          created_at?: string;
          id?: string;
          reason: string;
          store_id?: string;
        };
        Update: {
          actor_id?: string;
          amount?: number;
          courier_id?: string;
          created_at?: string;
          id?: string;
          reason?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "courier_debt_writeoffs_actor_id_fkey";
            columns: ["store_id", "actor_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "courier_debt_writeoffs_courier_id_fkey";
            columns: ["store_id", "courier_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "courier_debt_writeoffs_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      courier_handover_orders: {
        Row: {
          active: boolean;
          card_amount: number;
          cash_expected: number;
          handover_id: string;
          method: string;
          order_id: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          card_amount: number;
          cash_expected: number;
          handover_id: string;
          method: string;
          order_id: string;
          store_id?: string;
        };
        Update: {
          active?: boolean;
          card_amount?: number;
          cash_expected?: number;
          handover_id?: string;
          method?: string;
          order_id?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "courier_handover_orders_handover_id_fkey";
            columns: ["store_id", "handover_id"];
            isOneToOne: false;
            referencedRelation: "courier_handovers";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "courier_handover_orders_order_id_fkey";
            columns: ["store_id", "order_id"];
            isOneToOne: false;
            referencedRelation: "order_marks";
            referencedColumns: ["store_id", "order_id"];
          },
          {
            foreignKeyName: "courier_handover_orders_order_id_fkey";
            columns: ["store_id", "order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "courier_handover_orders_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      courier_handovers: {
        Row: {
          accepted_at: string;
          accepted_by: string;
          card_amount: number;
          cash_amount: number;
          client_key: string | null;
          confirmed_at: string | null;
          confirmed_by: string | null;
          courier_id: string;
          debt_paid: number;
          expected_cash: number;
          extra_amount: number;
          id: string;
          note: string | null;
          reopen_reason: string | null;
          reopened_at: string | null;
          reopened_by: string | null;
          shortfall: number;
          status: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          accepted_at?: string;
          accepted_by: string;
          card_amount?: number;
          cash_amount: number;
          client_key?: string | null;
          confirmed_at?: string | null;
          confirmed_by?: string | null;
          courier_id: string;
          debt_paid: number;
          expected_cash: number;
          extra_amount: number;
          id?: string;
          note?: string | null;
          reopen_reason?: string | null;
          reopened_at?: string | null;
          reopened_by?: string | null;
          shortfall: number;
          status: string;
          store_id?: string;
        };
        Update: {
          accepted_at?: string;
          accepted_by?: string;
          card_amount?: number;
          cash_amount?: number;
          client_key?: string | null;
          confirmed_at?: string | null;
          confirmed_by?: string | null;
          courier_id?: string;
          debt_paid?: number;
          expected_cash?: number;
          extra_amount?: number;
          id?: string;
          note?: string | null;
          reopen_reason?: string | null;
          reopened_at?: string | null;
          reopened_by?: string | null;
          shortfall?: number;
          status?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "courier_handovers_accepted_by_fkey";
            columns: ["store_id", "accepted_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "courier_handovers_confirmed_by_fkey";
            columns: ["store_id", "confirmed_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "courier_handovers_courier_id_fkey";
            columns: ["store_id", "courier_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "courier_handovers_reopened_by_fkey";
            columns: ["store_id", "reopened_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "courier_handovers_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_addresses: {
        Row: {
          address_line: string;
          apartment: string | null;
          building: string | null;
          city: string | null;
          created_at: string;
          entrance: string | null;
          floor: string | null;
          id: string;
          is_default: boolean;
          is_gift: boolean;
          label: string | null;
          landmark: string | null;
          last_used_at: string;
          lat: number | null;
          lng: number | null;
          store_id: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          address_line: string;
          apartment?: string | null;
          building?: string | null;
          city?: string | null;
          created_at?: string;
          entrance?: string | null;
          floor?: string | null;
          id?: string;
          is_default?: boolean;
          is_gift?: boolean;
          label?: string | null;
          landmark?: string | null;
          last_used_at?: string;
          lat?: number | null;
          lng?: number | null;
          store_id?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          address_line?: string;
          apartment?: string | null;
          building?: string | null;
          city?: string | null;
          created_at?: string;
          entrance?: string | null;
          floor?: string | null;
          id?: string;
          is_default?: boolean;
          is_gift?: boolean;
          label?: string | null;
          landmark?: string | null;
          last_used_at?: string;
          lat?: number | null;
          lng?: number | null;
          store_id?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "customer_addresses_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_addresses_user_id_fkey";
            columns: ["store_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      customer_return_lines: {
        Row: {
          created_at: string;
          id: string;
          line_no: number | null;
          order_item_id: string | null;
          quantity: number;
          reason: string;
          refund_amount: number;
          return_id: string;
          store_id: string;
          variant_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          line_no?: number | null;
          order_item_id?: string | null;
          quantity: number;
          reason: string;
          refund_amount: number;
          return_id: string;
          store_id?: string;
          variant_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          line_no?: number | null;
          order_item_id?: string | null;
          quantity?: number;
          reason?: string;
          refund_amount?: number;
          return_id?: string;
          store_id?: string;
          variant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "customer_return_lines_order_item_id_fkey";
            columns: ["store_id", "order_item_id"];
            isOneToOne: false;
            referencedRelation: "order_items";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "customer_return_lines_return_id_fkey";
            columns: ["store_id", "return_id"];
            isOneToOne: false;
            referencedRelation: "customer_returns";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "customer_return_lines_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "customer_return_lines_variant_id_fkey";
            columns: ["store_id", "variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      customer_return_refunds: {
        Row: {
          amount: number;
          created_at: string;
          id: string;
          method: string;
          return_id: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          created_at?: string;
          id?: string;
          method: string;
          return_id: string;
          store_id?: string;
        };
        Update: {
          amount?: number;
          created_at?: string;
          id?: string;
          method?: string;
          return_id?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "customer_return_refunds_return_id_fkey";
            columns: ["store_id", "return_id"];
            isOneToOne: false;
            referencedRelation: "customer_returns";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "customer_return_refunds_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      customer_returns: {
        Row: {
          created_at: string;
          created_by: string;
          exchange_sale_id: string | null;
          fee_refund: number;
          id: string;
          note: string | null;
          order_id: string | null;
          order_method: string | null;
          payload_hash: string;
          posted_at: string | null;
          refund_total: number;
          reject_reason: string | null;
          request_key: string;
          resolved_at: string | null;
          resolved_by: string | null;
          return_number: number;
          sale_id: string | null;
          source: string;
          status: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by: string;
          exchange_sale_id?: string | null;
          fee_refund?: number;
          id?: string;
          note?: string | null;
          order_id?: string | null;
          order_method?: string | null;
          payload_hash: string;
          posted_at?: string | null;
          refund_total: number;
          reject_reason?: string | null;
          request_key: string;
          resolved_at?: string | null;
          resolved_by?: string | null;
          return_number: number;
          sale_id?: string | null;
          source: string;
          status: string;
          store_id?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          exchange_sale_id?: string | null;
          fee_refund?: number;
          id?: string;
          note?: string | null;
          order_id?: string | null;
          order_method?: string | null;
          payload_hash?: string;
          posted_at?: string | null;
          refund_total?: number;
          reject_reason?: string | null;
          request_key?: string;
          resolved_at?: string | null;
          resolved_by?: string | null;
          return_number?: number;
          sale_id?: string | null;
          source?: string;
          status?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "customer_returns_created_by_fkey";
            columns: ["store_id", "created_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "customer_returns_exchange_sale_id_fkey";
            columns: ["store_id", "exchange_sale_id"];
            isOneToOne: false;
            referencedRelation: "counter_sales";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "customer_returns_order_id_fkey";
            columns: ["store_id", "order_id"];
            isOneToOne: false;
            referencedRelation: "order_marks";
            referencedColumns: ["store_id", "order_id"];
          },
          {
            foreignKeyName: "customer_returns_order_id_fkey";
            columns: ["store_id", "order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "customer_returns_resolved_by_fkey";
            columns: ["store_id", "resolved_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "customer_returns_sale_id_fkey";
            columns: ["store_id", "sale_id"];
            isOneToOne: false;
            referencedRelation: "counter_sales";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "customer_returns_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      delivery_closed_days: {
        Row: {
          created_at: string;
          day: string;
          note: string | null;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          day: string;
          note?: string | null;
          store_id?: string;
        };
        Update: {
          created_at?: string;
          day?: string;
          note?: string | null;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "delivery_closed_days_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      delivery_method_cities: {
        Row: {
          city: string;
          method_id: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          city: string;
          method_id: string;
          store_id?: string;
        };
        Update: {
          city?: string;
          method_id?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "delivery_method_cities_method_id_fkey";
            columns: ["store_id", "method_id"];
            isOneToOne: false;
            referencedRelation: "delivery_methods";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "delivery_method_cities_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      delivery_methods: {
        Row: {
          created_at: string;
          eta_max_days: number | null;
          eta_min_days: number | null;
          free_over: number | null;
          id: string;
          is_active: boolean;
          is_pickup: boolean;
          kind: string;
          name: string;
          position: number;
          price: number;
          reach_all: boolean;
          store_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          eta_max_days?: number | null;
          eta_min_days?: number | null;
          free_over?: number | null;
          id?: string;
          is_active?: boolean;
          is_pickup?: boolean;
          kind?: string;
          name: string;
          position?: number;
          price: number;
          reach_all?: boolean;
          store_id?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          eta_max_days?: number | null;
          eta_min_days?: number | null;
          free_over?: number | null;
          id?: string;
          is_active?: boolean;
          is_pickup?: boolean;
          kind?: string;
          name?: string;
          position?: number;
          price?: number;
          reach_all?: boolean;
          store_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "delivery_methods_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      delivery_slots: {
        Row: {
          capacity: number | null;
          created_at: string;
          end_time: string;
          id: string;
          is_pickup: boolean;
          start_time: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          capacity?: number | null;
          created_at?: string;
          end_time: string;
          id?: string;
          is_pickup: boolean;
          start_time: string;
          store_id?: string;
        };
        Update: {
          capacity?: number | null;
          created_at?: string;
          end_time?: string;
          id?: string;
          is_pickup?: boolean;
          start_time?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "delivery_slots_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      goods_receipt_costs: {
        Row: {
          additional_costs: number | null;
          created_at: string;
          receipt_id: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          additional_costs?: number | null;
          created_at?: string;
          receipt_id: string;
          store_id?: string;
        };
        Update: {
          additional_costs?: number | null;
          created_at?: string;
          receipt_id?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "goods_receipt_costs_receipt_id_fkey";
            columns: ["store_id", "receipt_id"];
            isOneToOne: false;
            referencedRelation: "goods_receipts";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "goods_receipt_costs_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      goods_receipt_line_costs: {
        Row: {
          created_at: string;
          line_id: string;
          store_id: string;
          unit_cost: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          line_id: string;
          store_id?: string;
          unit_cost: number;
        };
        Update: {
          created_at?: string;
          line_id?: string;
          store_id?: string;
          unit_cost?: number;
        };
        Relationships: [
          {
            foreignKeyName: "goods_receipt_line_costs_line_id_fkey";
            columns: ["store_id", "line_id"];
            isOneToOne: false;
            referencedRelation: "goods_receipt_lines";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "goods_receipt_line_costs_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      goods_receipt_lines: {
        Row: {
          created_at: string;
          entry_ids: string[];
          id: string;
          quantity: number;
          receipt_id: string;
          sort_order: number;
          store_id: string;
          variant_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          entry_ids?: string[];
          id?: string;
          quantity: number;
          receipt_id: string;
          sort_order?: number;
          store_id?: string;
          variant_id: string;
        };
        Update: {
          created_at?: string;
          entry_ids?: string[];
          id?: string;
          quantity?: number;
          receipt_id?: string;
          sort_order?: number;
          store_id?: string;
          variant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "goods_receipt_lines_receipt_id_fkey";
            columns: ["store_id", "receipt_id"];
            isOneToOne: false;
            referencedRelation: "goods_receipts";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "goods_receipt_lines_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "goods_receipt_lines_variant_id_fkey";
            columns: ["store_id", "variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      goods_receipts: {
        Row: {
          copied_from_id: string | null;
          created_at: string;
          created_by: string | null;
          id: string;
          note: string | null;
          posted_at: string | null;
          posted_by: string | null;
          posting_date: string;
          receipt_number: string;
          reference_note: string | null;
          status: string;
          store_id: string;
          supplier_id: string | null;
          transaction_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          copied_from_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          note?: string | null;
          posted_at?: string | null;
          posted_by?: string | null;
          posting_date?: string;
          receipt_number?: string;
          reference_note?: string | null;
          status?: string;
          store_id?: string;
          supplier_id?: string | null;
          transaction_id?: string | null;
          updated_at?: string;
        };
        Update: {
          copied_from_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          note?: string | null;
          posted_at?: string | null;
          posted_by?: string | null;
          posting_date?: string;
          receipt_number?: string;
          reference_note?: string | null;
          status?: string;
          store_id?: string;
          supplier_id?: string | null;
          transaction_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "goods_receipts_copied_from_fkey";
            columns: ["store_id", "copied_from_id"];
            isOneToOne: false;
            referencedRelation: "goods_receipts";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "goods_receipts_created_by_fkey";
            columns: ["store_id", "created_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "goods_receipts_posted_by_fkey";
            columns: ["store_id", "posted_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "goods_receipts_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "goods_receipts_supplier_id_fkey";
            columns: ["store_id", "supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      messaging_credentials: {
        Row: {
          instance_id: string;
          key_version: number;
          last_checked_at: string | null;
          provider: string;
          sender_phone: string | null;
          status: string;
          store_id: string;
          token_ciphertext: string;
          token_iv: string;
          token_last4: string;
          token_tag: string;
          updated_at: string;
          updated_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          instance_id: string;
          key_version: number;
          last_checked_at?: string | null;
          provider: string;
          sender_phone?: string | null;
          status: string;
          store_id: string;
          token_ciphertext: string;
          token_iv: string;
          token_last4: string;
          token_tag: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          instance_id?: string;
          key_version?: number;
          last_checked_at?: string | null;
          provider?: string;
          sender_phone?: string | null;
          status?: string;
          store_id?: string;
          token_ciphertext?: string;
          token_iv?: string;
          token_last4?: string;
          token_tag?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "messaging_credentials_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "messaging_credentials_store_id_updated_by_fkey";
            columns: ["store_id", "updated_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      notifications: {
        Row: {
          attempts: number;
          channel: string;
          created_at: string;
          error_message: string | null;
          id: string;
          last_attempt_at: string | null;
          payload: NonNullable<Json>;
          recipient: string;
          sent_at: string | null;
          status: string;
          store_id: string;
          type: string;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          attempts?: number;
          channel?: string;
          created_at?: string;
          error_message?: string | null;
          id?: string;
          last_attempt_at?: string | null;
          payload?: NonNullable<Json>;
          recipient: string;
          sent_at?: string | null;
          status?: string;
          store_id?: string;
          type: string;
          user_id?: string | null;
        };
        Update: {
          attempts?: number;
          channel?: string;
          created_at?: string;
          error_message?: string | null;
          id?: string;
          last_attempt_at?: string | null;
          payload?: NonNullable<Json>;
          recipient?: string;
          sent_at?: string | null;
          status?: string;
          store_id?: string;
          type?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "notifications_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notifications_user_id_fkey";
            columns: ["store_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      order_window_changes: {
        Row: {
          changed_at: string;
          changed_by: string | null;
          id: string;
          new_value: Json;
          old_value: Json;
          order_id: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          changed_at?: string;
          changed_by?: string | null;
          id?: string;
          new_value: Json;
          old_value: Json;
          order_id: string;
          store_id?: string;
        };
        Update: {
          changed_at?: string;
          changed_by?: string | null;
          id?: string;
          new_value?: Json;
          old_value?: Json;
          order_id?: string;
          store_id?: string;
        };
        Relationships: [];
      };
      order_address_changes: {
        Row: {
          changed_at: string;
          changed_by: string | null;
          id: string;
          kind: string;
          new_value: Json;
          old_value: Json;
          order_id: string;
          reason: string | null;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          changed_at?: string;
          changed_by?: string | null;
          id?: string;
          kind: string;
          new_value: Json;
          old_value: Json;
          order_id: string;
          reason?: string | null;
          store_id?: string;
        };
        Update: {
          changed_at?: string;
          changed_by?: string | null;
          id?: string;
          kind?: string;
          new_value?: Json;
          old_value?: Json;
          order_id?: string;
          reason?: string | null;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "order_address_changes_order_id_fkey";
            columns: ["store_id", "order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "order_address_changes_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      order_admin_notes: {
        Row: {
          notes: string;
          order_id: string;
          store_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          notes: string;
          order_id: string;
          store_id?: string;
          updated_at?: string;
        };
        Update: {
          notes?: string;
          order_id?: string;
          store_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "order_admin_notes_order_id_fkey";
            columns: ["store_id", "order_id"];
            isOneToOne: false;
            referencedRelation: "order_marks";
            referencedColumns: ["store_id", "order_id"];
          },
          {
            foreignKeyName: "order_admin_notes_order_id_fkey";
            columns: ["store_id", "order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "order_admin_notes_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      order_calls: {
        Row: {
          called_by: string;
          created_at: string;
          id: string;
          note: string | null;
          order_id: string;
          outcome: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          called_by: string;
          created_at?: string;
          id?: string;
          note?: string | null;
          order_id: string;
          outcome: string;
          store_id?: string;
        };
        Update: {
          called_by?: string;
          created_at?: string;
          id?: string;
          note?: string | null;
          order_id?: string;
          outcome?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "order_calls_called_by_fkey";
            columns: ["store_id", "called_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "order_calls_order_id_fkey";
            columns: ["store_id", "order_id"];
            isOneToOne: false;
            referencedRelation: "order_marks";
            referencedColumns: ["store_id", "order_id"];
          },
          {
            foreignKeyName: "order_calls_order_id_fkey";
            columns: ["store_id", "order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "order_calls_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      order_cancellations: {
        Row: {
          actor_id: string | null;
          cancelled_by_role: string;
          created_at: string;
          id: string;
          order_id: string;
          reason: string | null;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id?: string | null;
          cancelled_by_role: string;
          created_at?: string;
          id?: string;
          order_id: string;
          reason?: string | null;
          store_id?: string;
        };
        Update: {
          actor_id?: string | null;
          cancelled_by_role?: string;
          created_at?: string;
          id?: string;
          order_id?: string;
          reason?: string | null;
          store_id?: string;
        };
        Relationships: [];
      };
      order_carrier_handoffs: {
        Row: {
          actor_id: string;
          carrier_name: string;
          cost_azn: number | null;
          created_at: string;
          id: string;
          order_id: string;
          store_id: string;
          tracking_ref: string | null;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          carrier_name: string;
          cost_azn?: number | null;
          created_at?: string;
          id?: string;
          order_id: string;
          store_id?: string;
          tracking_ref?: string | null;
        };
        Update: {
          actor_id?: string;
          carrier_name?: string;
          cost_azn?: number | null;
          created_at?: string;
          id?: string;
          order_id?: string;
          store_id?: string;
          tracking_ref?: string | null;
        };
        Relationships: [];
      };
      order_courier_events: {
        Row: {
          actor_id: string;
          amount: number | null;
          created_at: string;
          id: string;
          item_id: string;
          kind: string;
          movement_id: string | null;
          note: string | null;
          order_id: string;
          quantity: number | null;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          amount?: number | null;
          created_at?: string;
          id?: string;
          item_id: string;
          kind: string;
          movement_id?: string | null;
          note?: string | null;
          order_id: string;
          quantity?: number | null;
          store_id?: string;
        };
        Update: {
          actor_id?: string;
          amount?: number | null;
          created_at?: string;
          id?: string;
          item_id?: string;
          kind?: string;
          movement_id?: string | null;
          note?: string | null;
          order_id?: string;
          quantity?: number | null;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "order_courier_events_actor_id_fkey";
            columns: ["store_id", "actor_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "order_courier_events_item_id_fkey";
            columns: ["store_id", "item_id"];
            isOneToOne: false;
            referencedRelation: "order_items";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "order_courier_events_movement_id_fkey";
            columns: ["store_id", "movement_id"];
            isOneToOne: false;
            referencedRelation: "stock_movements";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "order_courier_events_order_id_fkey";
            columns: ["store_id", "order_id"];
            isOneToOne: false;
            referencedRelation: "order_marks";
            referencedColumns: ["store_id", "order_id"];
          },
          {
            foreignKeyName: "order_courier_events_order_id_fkey";
            columns: ["store_id", "order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "order_courier_events_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      order_delivery_attempts: {
        Row: {
          actor_id: string;
          attempt_no: number;
          created_at: string;
          id: string;
          next_delivery_date: string | null;
          note: string | null;
          order_id: string;
          reason: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          attempt_no: number;
          created_at?: string;
          id?: string;
          next_delivery_date?: string | null;
          note?: string | null;
          order_id: string;
          reason: string;
          store_id?: string;
        };
        Update: {
          actor_id?: string;
          attempt_no?: number;
          created_at?: string;
          id?: string;
          next_delivery_date?: string | null;
          note?: string | null;
          order_id?: string;
          reason?: string;
          store_id?: string;
        };
        Relationships: [];
      };
      order_failed_cancels: {
        Row: {
          actor_id: string;
          created_at: string;
          fault: string;
          id: string;
          kept_fee: number;
          order_id: string;
          paid_by_transfer: number;
          reason: string | null;
          refund_due: number;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          created_at?: string;
          fault: string;
          id?: string;
          kept_fee: number;
          order_id: string;
          paid_by_transfer: number;
          reason?: string | null;
          refund_due: number;
          store_id?: string;
        };
        Update: {
          actor_id?: string;
          created_at?: string;
          fault?: string;
          id?: string;
          kept_fee?: number;
          order_id?: string;
          paid_by_transfer?: number;
          reason?: string | null;
          refund_due?: number;
          store_id?: string;
        };
        Relationships: [];
      };
      order_item_costs: {
        Row: {
          created_at: string;
          item_id: string;
          store_id: string;
          unit_cost: number | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          item_id: string;
          store_id?: string;
          unit_cost?: number | null;
        };
        Update: {
          created_at?: string;
          item_id?: string;
          store_id?: string;
          unit_cost?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "order_item_costs_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_item_costs_store_id_item_id_fkey";
            columns: ["store_id", "item_id"];
            isOneToOne: false;
            referencedRelation: "order_items";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      order_recipients: {
        Row: {
          call_first: string;
          card_from: string | null;
          card_text: string | null;
          created_at: string;
          hide_prices: boolean;
          order_id: string;
          payer: string;
          recipient_name: string;
          recipient_phone: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          call_first?: string;
          card_from?: string | null;
          card_text?: string | null;
          created_at?: string;
          hide_prices?: boolean;
          order_id: string;
          payer?: string;
          recipient_name: string;
          recipient_phone: string;
          store_id?: string;
        };
        Update: {
          call_first?: string;
          card_from?: string | null;
          card_text?: string | null;
          created_at?: string;
          hide_prices?: boolean;
          order_id?: string;
          payer?: string;
          recipient_name?: string;
          recipient_phone?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "order_recipients_order_id_fkey";
            columns: ["store_id", "order_id"];
            isOneToOne: true;
            referencedRelation: "order_marks";
            referencedColumns: ["store_id", "order_id"];
          },
          {
            foreignKeyName: "order_recipients_order_id_fkey";
            columns: ["store_id", "order_id"];
            isOneToOne: true;
            referencedRelation: "orders";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "order_recipients_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      order_items: {
        Row: {
          id: string;
          line_total: number;
          order_id: string;
          product_id: string | null;
          product_price_snapshot: number;
          product_title_snapshot: string;
          quantity: number;
          sku_snapshot: string | null;
          store_id: string;
          variant_id: string | null;
          variant_title_snapshot: string | null;
        };
        ComputedFields: never;
        Insert: {
          id?: string;
          line_total: number;
          order_id: string;
          product_id?: string | null;
          product_price_snapshot: number;
          product_title_snapshot: string;
          quantity: number;
          sku_snapshot?: string | null;
          store_id?: string;
          variant_id?: string | null;
          variant_title_snapshot?: string | null;
        };
        Update: {
          id?: string;
          line_total?: number;
          order_id?: string;
          product_id?: string | null;
          product_price_snapshot?: number;
          product_title_snapshot?: string;
          quantity?: number;
          sku_snapshot?: string | null;
          store_id?: string;
          variant_id?: string | null;
          variant_title_snapshot?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey";
            columns: ["store_id", "order_id"];
            isOneToOne: false;
            referencedRelation: "order_marks";
            referencedColumns: ["store_id", "order_id"];
          },
          {
            foreignKeyName: "order_items_order_id_fkey";
            columns: ["store_id", "order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "order_items_product_id_fkey";
            columns: ["store_id", "product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "order_items_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_items_variant_id_fkey";
            columns: ["store_id", "variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      order_status_history: {
        Row: {
          changed_at: string;
          changed_by: string | null;
          id: string;
          new_status: string;
          old_status: string | null;
          order_id: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          changed_at?: string;
          changed_by?: string | null;
          id?: string;
          new_status: string;
          old_status?: string | null;
          order_id: string;
          store_id?: string;
        };
        Update: {
          changed_at?: string;
          changed_by?: string | null;
          id?: string;
          new_status?: string;
          old_status?: string | null;
          order_id?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "order_status_history_order_id_fkey";
            columns: ["store_id", "order_id"];
            isOneToOne: false;
            referencedRelation: "order_marks";
            referencedColumns: ["store_id", "order_id"];
          },
          {
            foreignKeyName: "order_status_history_order_id_fkey";
            columns: ["store_id", "order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "order_status_history_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      order_transfers: {
        Row: {
          amount: number;
          created_at: string;
          id: string;
          note: string | null;
          order_id: string;
          recorded_by: string;
          store_id: string;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          created_at?: string;
          id?: string;
          note?: string | null;
          order_id: string;
          recorded_by: string;
          store_id?: string;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
        };
        Update: {
          amount?: number;
          created_at?: string;
          id?: string;
          note?: string | null;
          order_id?: string;
          recorded_by?: string;
          store_id?: string;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "order_transfers_order_id_fkey";
            columns: ["store_id", "order_id"];
            isOneToOne: false;
            referencedRelation: "order_marks";
            referencedColumns: ["store_id", "order_id"];
          },
          {
            foreignKeyName: "order_transfers_order_id_fkey";
            columns: ["store_id", "order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "order_transfers_recorded_by_fkey";
            columns: ["store_id", "recorded_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "order_transfers_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_transfers_voided_by_fkey";
            columns: ["store_id", "voided_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      orders: {
        Row: {
          address_changed_at: string | null;
          address_source: string | null;
          apartment: string | null;
          building: string | null;
          city: string | null;
          confirmed_total: number | null;
          coupon_id: string | null;
          carrier_user_id: string | null;
          carrier_name: string | null;
          delivery_slot_end: string | null;
          delivery_slot_id: string | null;
          delivery_slot_start: string | null;
          delivery_time_choice: string | null;
          next_delivery_date: string | null;
          promised_from: string | null;
          promised_to: string | null;
          tracking_ref: string | null;
          courier_id: string | null;
          courier_note: string | null;
          created_at: string;
          customer_address_id: string | null;
          customer_name: string;
          customer_phone: string;
          delivery_address: string;
          delivery_fee_azn: number | null;
          delivery_lat: number | null;
          delivery_lng: number | null;
          delivery_method_id: string | null;
          delivery_method_name: string | null;
          discount_azn: number;
          entered_by: string | null;
          entrance: string | null;
          floor: string | null;
          id: string;
          is_pickup: boolean;
          landmark: string | null;
          notes: string | null;
          order_number: number;
          place_id: string | null;
          seller_id: string | null;
          source: string;
          status: Database["public"]["Enums"]["order_status"];
          stock_taken_at_placement: boolean;
          store_id: string;
          subtotal_azn: number;
          total_azn: number;
          updated_at: string;
          user_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          address_changed_at?: string | null;
          address_source?: string | null;
          apartment?: string | null;
          building?: string | null;
          city?: string | null;
          confirmed_total?: number | null;
          coupon_id?: string | null;
          carrier_user_id?: string | null;
          carrier_name?: string | null;
          delivery_slot_end?: string | null;
          delivery_slot_id?: string | null;
          delivery_slot_start?: string | null;
          delivery_time_choice?: string | null;
          next_delivery_date?: string | null;
          promised_from?: string | null;
          promised_to?: string | null;
          tracking_ref?: string | null;
          courier_id?: string | null;
          courier_note?: string | null;
          created_at?: string;
          customer_address_id?: string | null;
          customer_name: string;
          customer_phone: string;
          delivery_address: string;
          delivery_fee_azn?: number | null;
          delivery_lat?: number | null;
          delivery_lng?: number | null;
          delivery_method_id?: string | null;
          delivery_method_name?: string | null;
          discount_azn?: number;
          entered_by?: string | null;
          entrance?: string | null;
          floor?: string | null;
          id?: string;
          is_pickup?: boolean;
          landmark?: string | null;
          notes?: string | null;
          order_number?: number;
          place_id?: string | null;
          seller_id?: string | null;
          source?: string;
          status?: Database["public"]["Enums"]["order_status"];
          stock_taken_at_placement?: boolean;
          store_id?: string;
          subtotal_azn: number;
          total_azn: number;
          updated_at?: string;
          user_id?: string | null;
        };
        Update: {
          address_changed_at?: string | null;
          address_source?: string | null;
          apartment?: string | null;
          building?: string | null;
          city?: string | null;
          confirmed_total?: number | null;
          coupon_id?: string | null;
          carrier_user_id?: string | null;
          carrier_name?: string | null;
          delivery_slot_end?: string | null;
          delivery_slot_id?: string | null;
          delivery_slot_start?: string | null;
          delivery_time_choice?: string | null;
          next_delivery_date?: string | null;
          promised_from?: string | null;
          promised_to?: string | null;
          tracking_ref?: string | null;
          courier_id?: string | null;
          courier_note?: string | null;
          created_at?: string;
          customer_address_id?: string | null;
          customer_name?: string;
          customer_phone?: string;
          delivery_address?: string;
          delivery_fee_azn?: number | null;
          delivery_lat?: number | null;
          delivery_lng?: number | null;
          delivery_method_id?: string | null;
          delivery_method_name?: string | null;
          discount_azn?: number;
          entered_by?: string | null;
          entrance?: string | null;
          floor?: string | null;
          id?: string;
          is_pickup?: boolean;
          landmark?: string | null;
          notes?: string | null;
          order_number?: number;
          place_id?: string | null;
          seller_id?: string | null;
          source?: string;
          status?: Database["public"]["Enums"]["order_status"];
          stock_taken_at_placement?: boolean;
          store_id?: string;
          subtotal_azn?: number;
          total_azn?: number;
          updated_at?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "orders_coupon_id_fkey";
            columns: ["store_id", "coupon_id"];
            isOneToOne: false;
            referencedRelation: "coupons";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "orders_courier_id_fkey";
            columns: ["store_id", "courier_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "orders_delivery_method_id_fkey";
            columns: ["store_id", "delivery_method_id"];
            isOneToOne: false;
            referencedRelation: "delivery_methods";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "orders_delivery_slot_id_fkey";
            columns: ["store_id", "delivery_slot_id"];
            isOneToOne: false;
            referencedRelation: "delivery_slots";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "orders_entered_by_fkey";
            columns: ["store_id", "entered_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "orders_seller_id_fkey";
            columns: ["store_id", "seller_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "orders_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "orders_user_id_fkey";
            columns: ["store_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      otp_requests: {
        Row: {
          attempts: number;
          code_hash: string;
          created_at: string;
          expires_at: string;
          id: string;
          phone: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          attempts?: number;
          code_hash: string;
          created_at?: string;
          expires_at?: string;
          id?: string;
          phone: string;
          store_id?: string;
        };
        Update: {
          attempts?: number;
          code_hash?: string;
          created_at?: string;
          expires_at?: string;
          id?: string;
          phone?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "otp_requests_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      otp_ip_log: {
        Row: {
          created_at: string;
          id: number;
          ip: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: number;
          ip: string;
          store_id: string;
        };
        Update: {
          created_at?: string;
          id?: number;
          ip?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "otp_ip_log_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      otp_send_log: {
        Row: {
          created_at: string;
          id: number;
          phone: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: number;
          phone: string;
          store_id: string;
        };
        Update: {
          created_at?: string;
          id?: number;
          phone?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "otp_send_log_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      page_translations: {
        Row: {
          content: string;
          created_at: string;
          id: string;
          locale: string;
          meta_description: string | null;
          meta_title: string | null;
          page_id: string;
          store_id: string;
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          content?: string;
          created_at?: string;
          id?: string;
          locale: string;
          meta_description?: string | null;
          meta_title?: string | null;
          page_id: string;
          store_id?: string;
          title: string;
          updated_at?: string;
        };
        Update: {
          content?: string;
          created_at?: string;
          id?: string;
          locale?: string;
          meta_description?: string | null;
          meta_title?: string | null;
          page_id?: string;
          store_id?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "page_translations_page_id_fkey";
            columns: ["store_id", "page_id"];
            isOneToOne: false;
            referencedRelation: "pages";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "page_translations_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      pages: {
        Row: {
          created_at: string;
          id: string;
          is_system: boolean;
          published: boolean;
          show_in_footer: boolean;
          show_in_header: boolean;
          slug: string;
          sort_order: number;
          store_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          is_system?: boolean;
          published?: boolean;
          show_in_footer?: boolean;
          show_in_header?: boolean;
          slug: string;
          sort_order?: number;
          store_id?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          is_system?: boolean;
          published?: boolean;
          show_in_footer?: boolean;
          show_in_header?: boolean;
          slug?: string;
          sort_order?: number;
          store_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "pages_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      password_login_throttle: {
        Row: {
          blocked_until: string | null;
          failed_count: number;
          phone: string;
          store_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          blocked_until?: string | null;
          failed_count?: number;
          phone: string;
          store_id: string;
          updated_at?: string;
        };
        Update: {
          blocked_until?: string | null;
          failed_count?: number;
          phone?: string;
          store_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "password_login_throttle_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      payment_methods: {
        Row: {
          active: boolean;
          code: string;
          label: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          code: string;
          label: string;
          store_id?: string;
        };
        Update: {
          active?: boolean;
          code?: string;
          label?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "payment_methods_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      permissions: {
        Row: {
          key: string;
          kind: string;
          label_key: string;
          module: string;
          requires: string | null;
          sort_order: number;
        };
        ComputedFields: never;
        Insert: {
          key: string;
          kind: string;
          label_key: string;
          module: string;
          requires?: string | null;
          sort_order: number;
        };
        Update: {
          key?: string;
          kind?: string;
          label_key?: string;
          module?: string;
          requires?: string | null;
          sort_order?: number;
        };
        Relationships: [
          {
            foreignKeyName: "permissions_requires_fkey";
            columns: ["requires"];
            isOneToOne: false;
            referencedRelation: "permissions";
            referencedColumns: ["key"];
          },
        ];
      };
      pickup_payments: {
        Row: {
          actor_id: string;
          amount: number;
          created_at: string;
          id: string;
          method: string;
          order_id: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          amount: number;
          created_at?: string;
          id?: string;
          method: string;
          order_id: string;
          store_id?: string;
        };
        Update: {
          actor_id?: string;
          amount?: number;
          created_at?: string;
          id?: string;
          method?: string;
          order_id?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "pickup_payments_actor_id_fkey";
            columns: ["store_id", "actor_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "pickup_payments_order_id_fkey";
            columns: ["store_id", "order_id"];
            isOneToOne: true;
            referencedRelation: "order_marks";
            referencedColumns: ["store_id", "order_id"];
          },
          {
            foreignKeyName: "pickup_payments_order_id_fkey";
            columns: ["store_id", "order_id"];
            isOneToOne: true;
            referencedRelation: "orders";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "pickup_payments_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      product_categories: {
        Row: {
          category_id: string;
          product_id: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          category_id: string;
          product_id: string;
          store_id?: string;
        };
        Update: {
          category_id?: string;
          product_id?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "product_categories_category_id_fkey";
            columns: ["store_id", "category_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "product_categories_product_id_fkey";
            columns: ["store_id", "product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "product_categories_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      product_images: {
        Row: {
          alt_text: string | null;
          id: string;
          product_id: string;
          sort_order: number;
          source: string;
          store_id: string;
          url: string;
          variant_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          alt_text?: string | null;
          id?: string;
          product_id: string;
          sort_order?: number;
          source?: string;
          store_id?: string;
          url: string;
          variant_id?: string | null;
        };
        Update: {
          alt_text?: string | null;
          id?: string;
          product_id?: string;
          sort_order?: number;
          source?: string;
          store_id?: string;
          url?: string;
          variant_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "product_images_product_id_fkey";
            columns: ["store_id", "product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "product_images_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "product_images_variant_id_fkey";
            columns: ["store_id", "variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      product_option_types: {
        Row: {
          id: string;
          name: string;
          product_id: string;
          sort_order: number;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          id?: string;
          name: string;
          product_id: string;
          sort_order?: number;
          store_id?: string;
        };
        Update: {
          id?: string;
          name?: string;
          product_id?: string;
          sort_order?: number;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "product_option_types_product_id_fkey";
            columns: ["store_id", "product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "product_option_types_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      product_option_values: {
        Row: {
          id: string;
          option_type_id: string;
          sort_order: number;
          store_id: string;
          value: string;
        };
        ComputedFields: never;
        Insert: {
          id?: string;
          option_type_id: string;
          sort_order?: number;
          store_id?: string;
          value: string;
        };
        Update: {
          id?: string;
          option_type_id?: string;
          sort_order?: number;
          store_id?: string;
          value?: string;
        };
        Relationships: [
          {
            foreignKeyName: "product_option_values_option_type_id_fkey";
            columns: ["store_id", "option_type_id"];
            isOneToOne: false;
            referencedRelation: "product_option_types";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "product_option_values_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      product_specs: {
        Row: {
          id: string;
          product_id: string;
          sort_order: number;
          spec_key: string;
          spec_value: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          id?: string;
          product_id: string;
          sort_order?: number;
          spec_key: string;
          spec_value: string;
          store_id?: string;
        };
        Update: {
          id?: string;
          product_id?: string;
          sort_order?: number;
          spec_key?: string;
          spec_value?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "product_specs_product_id_fkey";
            columns: ["store_id", "product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "product_specs_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      product_translations: {
        Row: {
          description: string | null;
          id: string;
          lang_code: string;
          product_id: string;
          store_id: string;
          title: string;
        };
        ComputedFields: never;
        Insert: {
          description?: string | null;
          id?: string;
          lang_code: string;
          product_id: string;
          store_id?: string;
          title: string;
        };
        Update: {
          description?: string | null;
          id?: string;
          lang_code?: string;
          product_id?: string;
          store_id?: string;
          title?: string;
        };
        Relationships: [
          {
            foreignKeyName: "product_translations_product_id_fkey";
            columns: ["store_id", "product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "product_translations_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      product_variants: {
        Row: {
          archived_at: string | null;
          barcode: string | null;
          created_at: string;
          id: string;
          is_default: boolean;
          low_stock_threshold: number | null;
          on_hand: number;
          price: number;
          product_id: string;
          sku: string | null;
          sort_order: number;
          store_id: string;
          track_stock: boolean;
          unit_of_measure: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          barcode?: string | null;
          created_at?: string;
          id?: string;
          is_default?: boolean;
          low_stock_threshold?: number | null;
          on_hand?: number;
          price: number;
          product_id: string;
          sku?: string | null;
          sort_order?: number;
          store_id?: string;
          track_stock?: boolean;
          unit_of_measure?: string;
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          barcode?: string | null;
          created_at?: string;
          id?: string;
          is_default?: boolean;
          low_stock_threshold?: number | null;
          on_hand?: number;
          price?: number;
          product_id?: string;
          sku?: string | null;
          sort_order?: number;
          store_id?: string;
          track_stock?: boolean;
          unit_of_measure?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "product_variants_product_id_fkey";
            columns: ["store_id", "product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "product_variants_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      products: {
        Row: {
          brand: string | null;
          created_at: string;
          id: string;
          is_deal_of_day: boolean;
          is_featured: boolean;
          is_on_sale: boolean;
          kind: string;
          original_price: number | null;
          price: number;
          search_text: string | null;
          search_vector: unknown;
          sku: string | null;
          slug: string;
          sort_order: number;
          status: string;
          status_changed_at: string | null;
          stock: number;
          store_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          brand?: string | null;
          created_at?: string;
          id?: string;
          is_deal_of_day?: boolean;
          is_featured?: boolean;
          is_on_sale?: boolean;
          kind?: string;
          original_price?: number | null;
          price: number;
          search_text?: string | null;
          search_vector?: unknown;
          sku?: string | null;
          slug: string;
          sort_order?: number;
          status?: string;
          status_changed_at?: string | null;
          stock?: number;
          store_id?: string;
          updated_at?: string;
        };
        Update: {
          brand?: string | null;
          created_at?: string;
          id?: string;
          is_deal_of_day?: boolean;
          is_featured?: boolean;
          is_on_sale?: boolean;
          kind?: string;
          original_price?: number | null;
          price?: number;
          search_text?: string | null;
          search_vector?: unknown;
          sku?: string | null;
          slug?: string;
          sort_order?: number;
          status?: string;
          status_changed_at?: string | null;
          stock?: number;
          store_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "products_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      reservation_payments: {
        Row: {
          actor_id: string;
          amount: number;
          created_at: string;
          id: string;
          method: string;
          reservation_id: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          amount: number;
          created_at?: string;
          id?: string;
          method: string;
          reservation_id: string;
          store_id?: string;
        };
        Update: {
          actor_id?: string;
          amount?: number;
          created_at?: string;
          id?: string;
          method?: string;
          reservation_id?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "reservation_payments_actor_id_fkey";
            columns: ["store_id", "actor_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "reservation_payments_reservation_id_fkey";
            columns: ["store_id", "reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "reservation_payments_reservation_id_fkey";
            columns: ["store_id", "reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations_view";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "reservation_payments_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      reservations: {
        Row: {
          agreed_price: number;
          assembly_batch_id: string | null;
          counter_sale_id: string | null;
          created_at: string;
          created_by: string;
          customer_name: string;
          customer_phone: string;
          expires_at: string | null;
          fulfilled_at: string | null;
          fulfilled_by: string | null;
          hold_type: string;
          id: string;
          notes: string | null;
          order_item_id: string | null;
          paid_amount: number;
          quantity: number;
          release_reason: string | null;
          released_at: string | null;
          released_by: string | null;
          reservation_number: string;
          status: string;
          store_id: string;
          updated_at: string;
          variant_id: string;
        };
        ComputedFields: never;
        Insert: {
          agreed_price: number;
          assembly_batch_id?: string | null;
          counter_sale_id?: string | null;
          created_at?: string;
          created_by: string;
          customer_name: string;
          customer_phone: string;
          expires_at?: string | null;
          fulfilled_at?: string | null;
          fulfilled_by?: string | null;
          hold_type?: string;
          id?: string;
          notes?: string | null;
          order_item_id?: string | null;
          paid_amount?: number;
          quantity: number;
          release_reason?: string | null;
          released_at?: string | null;
          released_by?: string | null;
          reservation_number: string;
          status?: string;
          store_id?: string;
          updated_at?: string;
          variant_id: string;
        };
        Update: {
          agreed_price?: number;
          assembly_batch_id?: string | null;
          counter_sale_id?: string | null;
          created_at?: string;
          created_by?: string;
          customer_name?: string;
          customer_phone?: string;
          expires_at?: string | null;
          fulfilled_at?: string | null;
          fulfilled_by?: string | null;
          hold_type?: string;
          id?: string;
          notes?: string | null;
          order_item_id?: string | null;
          paid_amount?: number;
          quantity?: number;
          release_reason?: string | null;
          released_at?: string | null;
          released_by?: string | null;
          reservation_number?: string;
          status?: string;
          store_id?: string;
          updated_at?: string;
          variant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "reservations_assembly_batch_fkey";
            columns: ["store_id", "assembly_batch_id"];
            isOneToOne: false;
            referencedRelation: "assembly_batches";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "reservations_counter_sale_id_fkey";
            columns: ["store_id", "counter_sale_id"];
            isOneToOne: false;
            referencedRelation: "counter_sales";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "reservations_created_by_fkey";
            columns: ["store_id", "created_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "reservations_fulfilled_by_fkey";
            columns: ["store_id", "fulfilled_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "reservations_order_item_id_fkey";
            columns: ["store_id", "order_item_id"];
            isOneToOne: false;
            referencedRelation: "order_items";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "reservations_released_by_fkey";
            columns: ["store_id", "released_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "reservations_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservations_variant_id_fkey";
            columns: ["store_id", "variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      role_template_permissions: {
        Row: {
          permission_key: string;
          template_key: string;
        };
        ComputedFields: never;
        Insert: {
          permission_key: string;
          template_key: string;
        };
        Update: {
          permission_key?: string;
          template_key?: string;
        };
        Relationships: [
          {
            foreignKeyName: "role_template_permissions_permission_key_fkey";
            columns: ["permission_key"];
            isOneToOne: false;
            referencedRelation: "permissions";
            referencedColumns: ["key"];
          },
          {
            foreignKeyName: "role_template_permissions_template_key_fkey";
            columns: ["template_key"];
            isOneToOne: false;
            referencedRelation: "role_templates";
            referencedColumns: ["key"];
          },
        ];
      };
      role_templates: {
        Row: {
          description_key: string | null;
          key: string;
          label_key: string;
          sort_order: number;
        };
        ComputedFields: never;
        Insert: {
          description_key?: string | null;
          key: string;
          label_key: string;
          sort_order: number;
        };
        Update: {
          description_key?: string | null;
          key?: string;
          label_key?: string;
          sort_order?: number;
        };
        Relationships: [];
      };
      sale_attribution_changes: {
        Row: {
          changed_at: string;
          changed_by: string;
          entity_id: string;
          entity_type: string;
          field: string;
          id: string;
          new_user_id: string;
          old_user_id: string | null;
          reason: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          changed_at?: string;
          changed_by: string;
          entity_id: string;
          entity_type: string;
          field: string;
          id?: string;
          new_user_id: string;
          old_user_id?: string | null;
          reason: string;
          store_id?: string;
        };
        Update: {
          changed_at?: string;
          changed_by?: string;
          entity_id?: string;
          entity_type?: string;
          field?: string;
          id?: string;
          new_user_id?: string;
          old_user_id?: string | null;
          reason?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "sale_attribution_changes_changed_by_fkey";
            columns: ["store_id", "changed_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "sale_attribution_changes_new_user_fkey";
            columns: ["store_id", "new_user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "sale_attribution_changes_old_user_fkey";
            columns: ["store_id", "old_user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "sale_attribution_changes_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      sale_line_parts: {
        Row: {
          cost_weight: number;
          created_at: string;
          id: string;
          line_no: number | null;
          list_price: number;
          order_item_id: string | null;
          part_no: number;
          price_share: number;
          quantity: number;
          returnable: boolean;
          sale_id: string | null;
          store_id: string;
          variant_id: string;
        };
        ComputedFields: never;
        Insert: {
          cost_weight: number;
          created_at?: string;
          id?: string;
          line_no?: number | null;
          list_price: number;
          order_item_id?: string | null;
          part_no: number;
          price_share: number;
          quantity: number;
          returnable: boolean;
          sale_id?: string | null;
          store_id?: string;
          variant_id: string;
        };
        Update: {
          cost_weight?: number;
          created_at?: string;
          id?: string;
          line_no?: number | null;
          list_price?: number;
          order_item_id?: string | null;
          part_no?: number;
          price_share?: number;
          quantity?: number;
          returnable?: boolean;
          sale_id?: string | null;
          store_id?: string;
          variant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "sale_line_parts_item_fkey";
            columns: ["store_id", "order_item_id"];
            isOneToOne: false;
            referencedRelation: "order_items";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "sale_line_parts_line_fkey";
            columns: ["store_id", "sale_id", "line_no"];
            isOneToOne: false;
            referencedRelation: "counter_sale_lines";
            referencedColumns: ["store_id", "sale_id", "line_no"];
          },
          {
            foreignKeyName: "sale_line_parts_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sale_line_parts_variant_fkey";
            columns: ["store_id", "variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      site_settings: {
        Row: {
          allow_negative_stock: boolean;
          colors: NonNullable<Json>;
          contact: NonNullable<Json>;
          created_at: string;
          delivery_fee_azn: number | null;
          favicon_url: string | null;
          fonts: NonNullable<Json>;
          footer_text: NonNullable<Json>;
          free_delivery_threshold_azn: number | null;
          id: string;
          logo_url: string | null;
          store_id: string;
          store_name: NonNullable<Json>;
          storefront_theme: string;
          updated_at: string;
          working_hours: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          allow_negative_stock?: boolean;
          colors?: NonNullable<Json>;
          contact?: NonNullable<Json>;
          created_at?: string;
          delivery_fee_azn?: number | null;
          favicon_url?: string | null;
          fonts?: NonNullable<Json>;
          footer_text?: NonNullable<Json>;
          free_delivery_threshold_azn?: number | null;
          id?: string;
          logo_url?: string | null;
          store_id?: string;
          store_name?: NonNullable<Json>;
          storefront_theme?: string;
          updated_at?: string;
          working_hours?: NonNullable<Json>;
        };
        Update: {
          allow_negative_stock?: boolean;
          colors?: NonNullable<Json>;
          contact?: NonNullable<Json>;
          created_at?: string;
          delivery_fee_azn?: number | null;
          favicon_url?: string | null;
          fonts?: NonNullable<Json>;
          footer_text?: NonNullable<Json>;
          free_delivery_threshold_azn?: number | null;
          id?: string;
          logo_url?: string | null;
          store_id?: string;
          store_name?: NonNullable<Json>;
          storefront_theme?: string;
          updated_at?: string;
          working_hours?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: "site_settings_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: true;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      size_guides: {
        Row: {
          category_id: string;
          created_at: string;
          headers: NonNullable<Json>;
          id: string;
          measurement_unit: string;
          rows: NonNullable<Json>;
          store_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          category_id: string;
          created_at?: string;
          headers?: NonNullable<Json>;
          id?: string;
          measurement_unit?: string;
          rows?: NonNullable<Json>;
          store_id?: string;
          updated_at?: string;
        };
        Update: {
          category_id?: string;
          created_at?: string;
          headers?: NonNullable<Json>;
          id?: string;
          measurement_unit?: string;
          rows?: NonNullable<Json>;
          store_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "size_guides_category_id_fkey";
            columns: ["store_id", "category_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "size_guides_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      staff_invites: {
        Row: {
          last_error: string | null;
          last_sent_at: string | null;
          last_status: string;
          sent_count: number;
          sent_on: string;
          store_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          last_error?: string | null;
          last_sent_at?: string | null;
          last_status: string;
          sent_count?: number;
          sent_on: string;
          store_id?: string;
          user_id: string;
        };
        Update: {
          last_error?: string | null;
          last_sent_at?: string | null;
          last_status?: string;
          sent_count?: number;
          sent_on?: string;
          store_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "staff_invites_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "staff_invites_user_fkey";
            columns: ["store_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      stock_movement_costs: {
        Row: {
          computed_at: string;
          created_at: string;
          has_unknown_cost_basis: boolean;
          movement_id: string;
          posting_date: string;
          quantity_delta: number;
          running_avg_cost: number;
          running_cost_basis_qty: number;
          running_quantity: number;
          seq: number;
          store_id: string;
          total_cost: number;
          unit_cost: number;
          variant_id: string;
        };
        ComputedFields: never;
        Insert: {
          computed_at?: string;
          created_at: string;
          has_unknown_cost_basis?: boolean;
          movement_id: string;
          posting_date: string;
          quantity_delta: number;
          running_avg_cost: number;
          running_cost_basis_qty: number;
          running_quantity: number;
          seq?: never;
          store_id?: string;
          total_cost: number;
          unit_cost: number;
          variant_id: string;
        };
        Update: {
          computed_at?: string;
          created_at?: string;
          has_unknown_cost_basis?: boolean;
          movement_id?: string;
          posting_date?: string;
          quantity_delta?: number;
          running_avg_cost?: number;
          running_cost_basis_qty?: number;
          running_quantity?: number;
          seq?: never;
          store_id?: string;
          total_cost?: number;
          unit_cost?: number;
          variant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "stock_movement_costs_movement_id_fkey";
            columns: ["store_id", "movement_id"];
            isOneToOne: false;
            referencedRelation: "stock_movements";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "stock_movement_costs_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_movement_costs_variant_id_fkey";
            columns: ["store_id", "variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      stock_movements: {
        Row: {
          actor_id: string | null;
          correlation_id: string | null;
          created_at: string;
          id: string;
          location_id: string | null;
          negative_stock_override: boolean;
          note: string | null;
          posting_date: string;
          quantity_delta: number;
          reason: Database["public"]["Enums"]["stock_movement_reason"];
          reference_id: string | null;
          reference_type: string | null;
          store_id: string;
          transaction_id: string | null;
          variant_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id?: string | null;
          correlation_id?: string | null;
          created_at?: string;
          id?: string;
          location_id?: string | null;
          negative_stock_override?: boolean;
          note?: string | null;
          posting_date?: string;
          quantity_delta: number;
          reason: Database["public"]["Enums"]["stock_movement_reason"];
          reference_id?: string | null;
          reference_type?: string | null;
          store_id?: string;
          transaction_id?: string | null;
          variant_id: string;
        };
        Update: {
          actor_id?: string | null;
          correlation_id?: string | null;
          created_at?: string;
          id?: string;
          location_id?: string | null;
          negative_stock_override?: boolean;
          note?: string | null;
          posting_date?: string;
          quantity_delta?: number;
          reason?: Database["public"]["Enums"]["stock_movement_reason"];
          reference_id?: string | null;
          reference_type?: string | null;
          store_id?: string;
          transaction_id?: string | null;
          variant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "stock_movements_actor_id_fkey";
            columns: ["store_id", "actor_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "stock_movements_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_movements_variant_id_fkey";
            columns: ["store_id", "variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      stocktake_line_snapshots: {
        Row: {
          captured_at: string;
          line_id: string;
          snapshot_on_hand: number;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          captured_at?: string;
          line_id: string;
          snapshot_on_hand: number;
          store_id?: string;
        };
        Update: {
          captured_at?: string;
          line_id?: string;
          snapshot_on_hand?: number;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "stocktake_line_snapshots_line_id_fkey";
            columns: ["store_id", "line_id"];
            isOneToOne: false;
            referencedRelation: "stocktake_lines";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "stocktake_line_snapshots_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      stocktake_lines: {
        Row: {
          counted_quantity: number;
          counter_id: string;
          created_at: string;
          id: string;
          location_note: string | null;
          stocktake_id: string;
          store_id: string;
          updated_at: string;
          variant_id: string;
        };
        ComputedFields: never;
        Insert: {
          counted_quantity: number;
          counter_id: string;
          created_at?: string;
          id?: string;
          location_note?: string | null;
          stocktake_id: string;
          store_id?: string;
          updated_at?: string;
          variant_id: string;
        };
        Update: {
          counted_quantity?: number;
          counter_id?: string;
          created_at?: string;
          id?: string;
          location_note?: string | null;
          stocktake_id?: string;
          store_id?: string;
          updated_at?: string;
          variant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "stocktake_lines_counter_id_fkey";
            columns: ["store_id", "counter_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "stocktake_lines_stocktake_id_fkey";
            columns: ["store_id", "stocktake_id"];
            isOneToOne: false;
            referencedRelation: "stocktakes";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "stocktake_lines_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stocktake_lines_variant_id_fkey";
            columns: ["store_id", "variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      stocktake_opening_costs: {
        Row: {
          cost_is_free: boolean;
          created_at: string;
          opening_unit_cost: number;
          stocktake_id: string;
          store_id: string;
          variant_id: string;
        };
        ComputedFields: never;
        Insert: {
          cost_is_free?: boolean;
          created_at?: string;
          opening_unit_cost: number;
          stocktake_id: string;
          store_id?: string;
          variant_id: string;
        };
        Update: {
          cost_is_free?: boolean;
          created_at?: string;
          opening_unit_cost?: number;
          stocktake_id?: string;
          store_id?: string;
          variant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "stocktake_opening_costs_stocktake_id_fkey";
            columns: ["store_id", "stocktake_id"];
            isOneToOne: false;
            referencedRelation: "stocktakes";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "stocktake_opening_costs_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stocktake_opening_costs_variant_id_fkey";
            columns: ["store_id", "variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      stocktake_resolutions: {
        Row: {
          chosen_line_id: string | null;
          resolution_type: string;
          resolved_at: string;
          resolved_by: string | null;
          resolved_latest_line_at: string;
          resolved_line_count: number;
          resolved_quantity: number;
          stocktake_id: string;
          store_id: string;
          variant_id: string;
        };
        ComputedFields: never;
        Insert: {
          chosen_line_id?: string | null;
          resolution_type: string;
          resolved_at?: string;
          resolved_by?: string | null;
          resolved_latest_line_at?: string;
          resolved_line_count?: number;
          resolved_quantity: number;
          stocktake_id: string;
          store_id?: string;
          variant_id: string;
        };
        Update: {
          chosen_line_id?: string | null;
          resolution_type?: string;
          resolved_at?: string;
          resolved_by?: string | null;
          resolved_latest_line_at?: string;
          resolved_line_count?: number;
          resolved_quantity?: number;
          stocktake_id?: string;
          store_id?: string;
          variant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "stocktake_resolutions_chosen_line_id_fkey";
            columns: ["store_id", "chosen_line_id"];
            isOneToOne: false;
            referencedRelation: "stocktake_lines";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "stocktake_resolutions_resolved_by_fkey";
            columns: ["store_id", "resolved_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "stocktake_resolutions_stocktake_id_fkey";
            columns: ["store_id", "stocktake_id"];
            isOneToOne: false;
            referencedRelation: "stocktakes";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "stocktake_resolutions_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stocktake_resolutions_variant_id_fkey";
            columns: ["store_id", "variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      stocktakes: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: string;
          is_full: boolean;
          is_opening_count: boolean;
          notes: string | null;
          posted_at: string | null;
          posted_by: string | null;
          posting_date: string | null;
          status: string;
          stocktake_number: string;
          store_id: string;
          title: string;
          transaction_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_full?: boolean;
          is_opening_count?: boolean;
          notes?: string | null;
          posted_at?: string | null;
          posted_by?: string | null;
          posting_date?: string | null;
          status?: string;
          stocktake_number?: string;
          store_id?: string;
          title: string;
          transaction_id?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_full?: boolean;
          is_opening_count?: boolean;
          notes?: string | null;
          posted_at?: string | null;
          posted_by?: string | null;
          posting_date?: string | null;
          status?: string;
          stocktake_number?: string;
          store_id?: string;
          title?: string;
          transaction_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "stocktakes_created_by_fkey";
            columns: ["store_id", "created_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "stocktakes_posted_by_fkey";
            columns: ["store_id", "posted_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "stocktakes_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_counters: {
        Row: {
          counter_key: string;
          last_value: number;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          counter_key: string;
          last_value?: number;
          store_id: string;
        };
        Update: {
          counter_key?: string;
          last_value?: number;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_counters_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_domains: {
        Row: {
          created_at: string;
          hostname: string;
          id: string;
          is_primary: boolean;
          store_id: string;
          verified_at: string | null;
          verify_token: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          hostname: string;
          id?: string;
          is_primary?: boolean;
          store_id: string;
          verified_at?: string | null;
          verify_token?: string | null;
        };
        Update: {
          created_at?: string;
          hostname?: string;
          id?: string;
          is_primary?: boolean;
          store_id?: string;
          verified_at?: string | null;
          verify_token?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "store_domains_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_plan_invoices: {
        Row: {
          amount: number;
          billing_interval: string;
          claimed_at: string | null;
          created_at: string;
          currency: string;
          decided_at: string | null;
          decided_by: string | null;
          id: string;
          period_end: string | null;
          period_start: string | null;
          plan: string;
          status: string;
          store_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          billing_interval: string;
          claimed_at?: string | null;
          created_at?: string;
          currency?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          id?: string;
          period_end?: string | null;
          period_start?: string | null;
          plan: string;
          status?: string;
          store_id: string;
          updated_at?: string;
        };
        Update: {
          amount?: number;
          billing_interval?: string;
          claimed_at?: string | null;
          created_at?: string;
          currency?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          id?: string;
          period_end?: string | null;
          period_start?: string | null;
          plan?: string;
          status?: string;
          store_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_plan_invoices_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_plan_limits: {
        Row: {
          products: number | null;
          staff: number | null;
          store_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          products?: number | null;
          staff?: number | null;
          store_id: string;
          updated_at?: string;
        };
        Update: {
          products?: number | null;
          staff?: number | null;
          store_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_plan_limits_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: true;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_role_permissions: {
        Row: {
          permission_key: string;
          role_id: string;
          store_id: string;
        };
        ComputedFields: never;
        Insert: {
          permission_key: string;
          role_id: string;
          store_id?: string;
        };
        Update: {
          permission_key?: string;
          role_id?: string;
          store_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_role_permissions_permission_key_fkey";
            columns: ["permission_key"];
            isOneToOne: false;
            referencedRelation: "permissions";
            referencedColumns: ["key"];
          },
          {
            foreignKeyName: "store_role_permissions_role_fkey";
            columns: ["store_id", "role_id"];
            isOneToOne: false;
            referencedRelation: "store_roles";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "store_role_permissions_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_roles: {
        Row: {
          created_at: string;
          created_by: string | null;
          description: string | null;
          id: string;
          is_default: boolean;
          name: string;
          source_template_key: string | null;
          store_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          id?: string;
          is_default?: boolean;
          name: string;
          source_template_key?: string | null;
          store_id?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          description?: string | null;
          id?: string;
          is_default?: boolean;
          name?: string;
          source_template_key?: string | null;
          store_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_roles_source_template_key_fkey";
            columns: ["source_template_key"];
            isOneToOne: false;
            referencedRelation: "role_templates";
            referencedColumns: ["key"];
          },
          {
            foreignKeyName: "store_roles_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_settings: {
        Row: {
          description: string | null;
          key: string;
          store_id: string;
          updated_at: string | null;
          value: string;
        };
        ComputedFields: never;
        Insert: {
          description?: string | null;
          key: string;
          store_id?: string;
          updated_at?: string | null;
          value: string;
        };
        Update: {
          description?: string | null;
          key?: string;
          store_id?: string;
          updated_at?: string | null;
          value?: string;
        };
        Relationships: [
          {
            foreignKeyName: "store_settings_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      store_signups: {
        Row: {
          created_at: string;
          id: string;
          owner_name: string;
          phone: string;
          store_id: string;
          terms_accepted_at: string | null;
          terms_version: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          owner_name: string;
          phone: string;
          store_id: string;
          terms_accepted_at?: string | null;
          terms_version?: string | null;
        };
        Update: {
          created_at?: string;
          id?: string;
          owner_name?: string;
          phone?: string;
          store_id?: string;
          terms_accepted_at?: string | null;
          terms_version?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "store_signups_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      stores: {
        Row: {
          created_at: string;
          id: string;
          slug: string;
          status: string;
          trial_ends_at: string | null;
          trial_expired_at: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          slug: string;
          status?: string;
          trial_ends_at?: string | null;
          trial_expired_at?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          slug?: string;
          status?: string;
          trial_ends_at?: string | null;
          trial_expired_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      suppliers: {
        Row: {
          contact_info: string | null;
          created_at: string;
          id: string;
          is_active: boolean;
          name: string;
          notes: string | null;
          store_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          contact_info?: string | null;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name: string;
          notes?: string | null;
          store_id?: string;
          updated_at?: string;
        };
        Update: {
          contact_info?: string | null;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name?: string;
          notes?: string | null;
          store_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "suppliers_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      user_passwords: {
        Row: {
          created_at: string;
          password_hash: string;
          store_id: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          password_hash: string;
          store_id: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          password_hash?: string;
          store_id?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_passwords_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "user_passwords_user_fkey";
            columns: ["store_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      users: {
        Row: {
          created_at: string;
          default_address: string | null;
          email: string | null;
          full_name: string | null;
          id: string;
          phone: string | null;
          role: string;
          store_id: string;
          store_role_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          default_address?: string | null;
          email?: string | null;
          full_name?: string | null;
          id: string;
          phone?: string | null;
          role?: string;
          store_id?: string;
          store_role_id?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          default_address?: string | null;
          email?: string | null;
          full_name?: string | null;
          id?: string;
          phone?: string | null;
          role?: string;
          store_id?: string;
          store_role_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "users_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "users_store_role_fkey";
            columns: ["store_id", "store_role_id"];
            isOneToOne: false;
            referencedRelation: "store_roles";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      variant_barcodes: {
        Row: {
          barcode: string;
          created_at: string;
          id: string;
          is_primary: boolean;
          pack_quantity: number;
          pack_unit: string;
          source: string;
          store_id: string;
          variant_id: string;
        };
        ComputedFields: never;
        Insert: {
          barcode: string;
          created_at?: string;
          id?: string;
          is_primary?: boolean;
          pack_quantity?: number;
          pack_unit?: string;
          source?: string;
          store_id?: string;
          variant_id: string;
        };
        Update: {
          barcode?: string;
          created_at?: string;
          id?: string;
          is_primary?: boolean;
          pack_quantity?: number;
          pack_unit?: string;
          source?: string;
          store_id?: string;
          variant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "variant_barcodes_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "variant_barcodes_variant_id_fkey";
            columns: ["store_id", "variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      variant_cost_corrections: {
        Row: {
          actor_id: string;
          created_at: string;
          id: string;
          new_cost: number;
          note: string;
          old_cost: number;
          store_id: string;
          variant_id: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id: string;
          created_at?: string;
          id?: string;
          new_cost: number;
          note: string;
          old_cost: number;
          store_id?: string;
          variant_id: string;
        };
        Update: {
          actor_id?: string;
          created_at?: string;
          id?: string;
          new_cost?: number;
          note?: string;
          old_cost?: number;
          store_id?: string;
          variant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "variant_cost_corrections_store_id_actor_id_fkey";
            columns: ["store_id", "actor_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "variant_cost_corrections_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "variant_cost_corrections_store_id_variant_id_fkey";
            columns: ["store_id", "variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      variant_costs: {
        Row: {
          avg_cost: number | null;
          basis_qty: number;
          cost_is_free: boolean;
          cost_price: number;
          has_unknown_cost_basis: boolean;
          opening_cost: number | null;
          running_qty: number;
          store_id: string;
          updated_at: string;
          variant_id: string;
        };
        ComputedFields: never;
        Insert: {
          avg_cost?: number | null;
          basis_qty?: number;
          cost_is_free?: boolean;
          cost_price?: number;
          has_unknown_cost_basis?: boolean;
          opening_cost?: number | null;
          running_qty?: number;
          store_id?: string;
          updated_at?: string;
          variant_id: string;
        };
        Update: {
          avg_cost?: number | null;
          basis_qty?: number;
          cost_is_free?: boolean;
          cost_price?: number;
          has_unknown_cost_basis?: boolean;
          opening_cost?: number | null;
          running_qty?: number;
          store_id?: string;
          updated_at?: string;
          variant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "variant_costs_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "variant_costs_variant_id_fkey";
            columns: ["store_id", "variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      variant_option_values: {
        Row: {
          option_value_id: string;
          store_id: string;
          variant_id: string;
        };
        ComputedFields: never;
        Insert: {
          option_value_id: string;
          store_id?: string;
          variant_id: string;
        };
        Update: {
          option_value_id?: string;
          store_id?: string;
          variant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "variant_option_values_option_value_id_fkey";
            columns: ["store_id", "option_value_id"];
            isOneToOne: false;
            referencedRelation: "product_option_values";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "variant_option_values_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "variant_option_values_variant_id_fkey";
            columns: ["store_id", "variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
      wishlists: {
        Row: {
          created_at: string;
          id: string;
          product_id: string;
          store_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          product_id: string;
          store_id?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          product_id?: string;
          store_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "wishlists_product_id_fkey";
            columns: ["store_id", "product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "wishlists_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "wishlists_user_id_fkey";
            columns: ["store_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
    };
    Views: {
      order_courier_balances: {
        Row: {
          item_id: string;
          last_event_at: string | null;
          line_quantity: number;
          line_total: number;
          not_returned_quantity: number | null;
          order_id: string;
          out_quantity: number | null;
          outstanding_quantity: number | null;
          owed_amount: number | null;
          product_title_snapshot: string;
          received_quantity: number | null;
          sku_snapshot: string | null;
          store_id: string;
          variant_title_snapshot: string | null;
          waived_amount: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "order_courier_events_item_id_fkey";
            columns: ["store_id", "item_id"];
            isOneToOne: false;
            referencedRelation: "order_items";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "order_courier_events_order_id_fkey";
            columns: ["store_id", "order_id"];
            isOneToOne: false;
            referencedRelation: "order_marks";
            referencedColumns: ["store_id", "order_id"];
          },
          {
            foreignKeyName: "order_courier_events_order_id_fkey";
            columns: ["store_id", "order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "order_courier_events_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      order_aged_holds: {
        Row: {
          created_at: string;
          customer_name: string;
          customer_phone: string;
          held_lines: number;
          held_units: number;
          id: string;
          oldest_hold_at: string;
          source: string;
          status: Database["public"]["Enums"]["order_status"];
          store_id: string;
          total_azn: number;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "orders_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      order_hold_queue: {
        Row: {
          held_before: number | null;
          hold_type: string;
          on_hand: number;
          order_id: string | null;
          product_id: string;
          quantity: number;
          reservation_id: string;
          variant_id: string;
        };
        ComputedFields: never;
        Relationships: [];
      };
      order_marks: {
        Row: {
          closed_day: boolean | null;
          last_call_at: string | null;
          no_answer: boolean | null;
          order_id: string;
          overpaid: boolean | null;
          paid_by_transfer: number | null;
          reconfirm: boolean | null;
          reconfirm_total: number | null;
          short_units: number | null;
          source: string;
          store_id: string;
          to_collect: number | null;
          unanswered_calls: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "orders_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
        ];
      };
      product_variant_availability: {
        Row: {
          available_quantity: number | null;
          deficit_quantity: number | null;
          on_hand: number;
          price: number;
          product_id: string;
          reserved_quantity: number | null;
          sku: string | null;
          track_stock: boolean;
          variant_id: string;
        };
        ComputedFields: never;
        Relationships: [];
      };
      product_variant_public_availability: {
        Row: {
          available_quantity: number | null;
          product_id: string | null;
          variant_id: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      reservations_view: {
        Row: {
          agreed_price: number;
          created_at: string;
          created_by: string;
          customer_name: string;
          customer_phone: string;
          effective_status: string | null;
          expires_at: string | null;
          fulfilled_at: string | null;
          fulfilled_by: string | null;
          hold_type: string;
          id: string;
          notes: string | null;
          paid_amount: number;
          quantity: number;
          release_reason: string | null;
          released_at: string | null;
          released_by: string | null;
          reservation_number: string;
          status: string;
          store_id: string;
          updated_at: string;
          variant_id: string;
        };
        ComputedFields: never;
        Insert: {
          agreed_price?: number | null;
          created_at?: string | null;
          created_by?: string | null;
          customer_name?: string | null;
          customer_phone?: string | null;
          effective_status?: never;
          expires_at?: string | null;
          fulfilled_at?: string | null;
          fulfilled_by?: string | null;
          hold_type?: string | null;
          id?: string | null;
          notes?: string | null;
          paid_amount?: number | null;
          quantity?: number | null;
          release_reason?: string | null;
          released_at?: string | null;
          released_by?: string | null;
          reservation_number?: string | null;
          status?: string | null;
          store_id?: string | null;
          updated_at?: string | null;
          variant_id?: string | null;
        };
        Update: {
          agreed_price?: number | null;
          created_at?: string | null;
          created_by?: string | null;
          customer_name?: string | null;
          customer_phone?: string | null;
          effective_status?: never;
          expires_at?: string | null;
          fulfilled_at?: string | null;
          fulfilled_by?: string | null;
          hold_type?: string | null;
          id?: string | null;
          notes?: string | null;
          paid_amount?: number | null;
          quantity?: number | null;
          release_reason?: string | null;
          released_at?: string | null;
          released_by?: string | null;
          reservation_number?: string | null;
          status?: string | null;
          store_id?: string | null;
          updated_at?: string | null;
          variant_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "reservations_created_by_fkey";
            columns: ["store_id", "created_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "reservations_fulfilled_by_fkey";
            columns: ["store_id", "fulfilled_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "reservations_released_by_fkey";
            columns: ["store_id", "released_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["store_id", "id"];
          },
          {
            foreignKeyName: "reservations_store_id_fkey";
            columns: ["store_id"];
            isOneToOne: false;
            referencedRelation: "stores";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservations_variant_id_fkey";
            columns: ["store_id", "variant_id"];
            isOneToOne: false;
            referencedRelation: "product_variants";
            referencedColumns: ["store_id", "id"];
          },
        ];
      };
    };
    Functions: {
      add_delivery_preset: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      add_store_isolation: {
        Args: { p_append_only?: boolean; p_table: unknown };
        Returns: undefined;
      };
      admin_delete_category: {
        Args: { p_category_id: string; p_target_category_id?: string };
        Returns: Json;
      };
      admin_duplicate_product: {
        Args: { p_product_id: string };
        Returns: string;
      };
      admin_reorder_brands: { Args: { p_ids: string[] }; Returns: undefined };
      admin_reorder_categories: {
        Args: { p_ids: string[]; p_parent_id: string };
        Returns: undefined;
      };
      admin_save_category: {
        Args: {
          p_category_id: string;
          p_icon_url: string;
          p_is_active?: boolean;
          p_parent_id: string;
          p_position?: number;
          p_slug: string;
          p_translations: Json;
        };
        Returns: string;
      };
      admin_save_product: {
        Args: { p_actor_id: string; p_payload: Json; p_product_id: string };
        Returns: string;
      };
      apply_order_address: {
        Args: { p_address: Json; p_order: string };
        Returns: undefined;
      };
      apply_order_delivery: {
        Args: { p_city: string | null; p_method: string; p_order: string };
        Returns: number;
      };
      apply_order_schedule: {
        Args: { p_order: string; p_schedule: Json };
        Returns: undefined;
      };
      approve_cash_close: {
        Args: { p_close_id: string; p_note: string; p_session_user: string };
        Returns: Json;
      };
      approve_customer_return: {
        Args: { p_actor: string; p_id: string };
        Returns: Json;
      };
      assembly_batch_json: { Args: { p_batch_id: string }; Returns: Json };
      assembly_batch_possible: {
        Args: { p_batch_id: string };
        Returns: number;
      };
      assembly_lower_hold: {
        Args: {
          p_actor_id: string;
          p_batch_id: string;
          p_qty: number;
          p_used: boolean;
          p_variant_id: string;
        };
        Returns: undefined;
      };
      assembly_release_holds: {
        Args: { p_actor_id: string; p_batch_id: string; p_reason: string };
        Returns: undefined;
      };
      assert_row_in_store: {
        Args: { p_id: string; p_table: string };
        Returns: undefined;
      };
      assert_rows_in_store: {
        Args: { p_ids: string[]; p_table: string };
        Returns: undefined;
      };
      assign_order_carrier: {
        Args: { p_actor: string; p_carrier: string; p_order: string };
        Returns: Json;
      };
      assign_order_seller: {
        Args: { p_actor: string; p_order: string; p_reason: string; p_seller: string };
        Returns: Json;
      };
      assign_order_courier: {
        Args: { p_actor: string; p_courier: string; p_order: string };
        Returns: Json;
      };
      assign_order_stock: {
        Args: { p_actor_id: string; p_order_id: string; p_store_id: string };
        Returns: undefined;
      };
      assign_store_role: {
        Args: { p_actor: string; p_role_id: string; p_user: string };
        Returns: string;
      };
      audit_entity_label: {
        Args: { p_entity: string; p_id: string };
        Returns: string;
      };
      audit_entity_label_in: {
        Args: { p_entity: string; p_id: string; p_store: string };
        Returns: string;
      };
      auth_ip_blocked: { Args: { p_ip: string }; Returns: boolean };
      break_bundles: {
        Args: {
          p_actor_id: string;
          p_box_product_id: string;
          p_boxes: number;
          p_note: string;
        };
        Returns: Json;
      };
      bundle_max_boxes: { Args: { p_product_id: string }; Returns: number };
      cash_box_expected: { Args: { p_store_id: string }; Returns: Json };
      cash_box_lock: { Args: { p_store_id: string }; Returns: undefined };
      cash_box_state: { Args: { p_session_user: string }; Returns: Json };
      cash_box_totals: { Args: { p_store_id: string }; Returns: Json };
      cash_count_amount: { Args: { p_counts: Json }; Returns: number };
      category_product_counts: {
        Args: Record<PropertyKey, never>;
        Returns: {
          category_id: string;
          product_count: number;
        }[];
      };
      change_counter_sale_seller: {
        Args: { p_actor: string; p_reason: string; p_sale: string; p_seller: string };
        Returns: Json;
      };
      change_order_address: {
        Args: {
          p_actor: string;
          p_address: Json;
          p_order: string;
          p_reason?: string;
        };
        Returns: Json;
      };
      change_order_carrier: {
        Args: { p_actor: string; p_carrier: string; p_order: string; p_reason: string };
        Returns: Json;
      };
      change_order_seller: {
        Args: { p_actor: string; p_order: string; p_reason: string; p_seller: string };
        Returns: Json;
      };
      change_team_member: {
        Args: {
          p_actor: string;
          p_role: string;
          p_store_role_id: string;
          p_user: string;
        };
        Returns: string;
      };
      close_cash_box: {
        Args: {
          p_kept_amount: number;
          p_period_close_id: string;
          p_reason: string;
          p_session_user: string;
          p_taken_by: string;
        };
        Returns: Json;
      };
      compute_delivery_window: {
        Args: { p_method: string; p_placed_at: string; p_store: string };
        Returns: {
          earliest: string;
          promised_from: string;
          promised_to: string;
        }[];
      };
      confirm_assembly: {
        Args: {
          p_actor_id: string;
          p_batch_id: string;
          p_boxes: number;
          p_idempotency_key: string;
        };
        Returns: Json;
      };
      confirm_courier_handover: {
        Args: { p_id: string; p_session_user: string };
        Returns: Json;
      };
      confirm_plan_invoice: {
        Args: { p_actor: string; p_invoice_id: string; p_now: string };
        Returns: {
          amount: number;
          billing_interval: string;
          claimed_at: string | null;
          created_at: string;
          currency: string;
          decided_at: string | null;
          decided_by: string | null;
          id: string;
          period_end: string | null;
          period_start: string | null;
          plan: string;
          status: string;
          store_id: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "store_plan_invoices";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      consume_otp_attempt: {
        Args: { p_code_hash: string; p_phone: string; p_store_id: string };
        Returns: Json;
      };
      correct_variant_cost: {
        Args: {
          p_actor_id: string;
          p_is_free?: boolean;
          p_new_cost: number;
          p_note: string;
          p_variant_id: string;
        };
        Returns: Json;
      };
      counter_customer_debts: {
        Args: { p_customer_id?: string; p_store_id: string };
        Returns: {
          balance: number;
          customer_id: string;
          debt_total: number;
          effective_limit: number;
          last_sale_at: string;
          name: string;
          overdue: boolean;
          owed_since: string;
          own_limit: number;
          paid_total: number;
          phone: string;
        }[];
      };
      counter_debt_lock: { Args: { p_store_id: string }; Returns: undefined };
      counter_return_split: {
        Args: { p_sale: string; p_total: number };
        Returns: {
          amount: number;
          method: string;
        }[];
      };
      counter_sale_json: { Args: { p_id: string }; Returns: Json };
      counter_settings_effective: {
        Args: { p_store_id: string };
        Returns: {
          above_list_max_pct: number | null;
          allow_above_list: boolean;
          allow_zero_price_sale: boolean;
          card_to_card_label: string | null;
          courier_debt_limit: number;
          debt_cap_amount: number;
          debt_cap_enabled: boolean;
          debt_default_limit: number;
          debt_overdue_days: number;
          discount_limit_pct: number;
          store_id: string;
          updated_at: string;
          updated_by: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "counter_settings";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      counter_store_open_debt: {
        Args: { p_store_id: string };
        Returns: number;
      };
      courier_cash_debts: {
        Args: { p_store_id: string };
        Returns: {
          balance: number;
          courier_id: string;
          debt_paid_total: number;
          full_name: string;
          handovers_waiting: number;
          phone: string;
          shortfall_total: number;
          written_off_total: number;
        }[];
      };
      courier_fix_pin: {
        Args: {
          p_courier: string;
          p_lat: number;
          p_lng: number;
          p_order: string;
        };
        Returns: undefined;
      };
      courier_held_summary: {
        Args: { p_session_user: string };
        Returns: Json;
      };
      courier_line_balance: { Args: { p_item_id: string }; Returns: Json };
      courier_order_due: { Args: { p_order_id: string }; Returns: number };
      courier_orders_to_settle: {
        Args: { p_courier_id: string; p_session_user: string };
        Returns: Json;
      };
      courier_set_order_status: {
        Args: {
          p_courier: string;
          p_order: string;
          p_refused?: Json;
          p_status: Database["public"]["Enums"]["order_status"];
        };
        Returns: {
          delivery_fee_azn: number;
          new_status: string;
          old_status: string;
          restocked_count: number;
          total_azn: number;
        }[];
      };
      create_customer_return: {
        Args: {
          p_actor: string;
          p_payload: Json;
          p_payload_hash: string;
          p_request_key: string;
        };
        Returns: Json;
      };
      create_reservation: {
        Args: {
          p_actor_id?: string;
          p_agreed_price: number;
          p_customer_name: string;
          p_customer_phone: string;
          p_expires_at?: string;
          p_hold_type?: string;
          p_notes?: string;
          p_paid_amount?: number;
          p_payment_method?: string;
          p_quantity: number;
          p_reservation_number?: string;
          p_variant_id: string;
        };
        Returns: Json;
      };
      create_store_role: {
        Args: {
          p_actor: string;
          p_description: string;
          p_name: string;
          p_source_role_id: string;
          p_template_key: string;
        };
        Returns: string;
      };
      current_store_id: { Args: Record<PropertyKey, never>; Returns: string };
      customer_can_review: {
        Args: { p_product_id: string; p_user_id: string };
        Returns: string;
      };
      customer_return_json: { Args: { p_id: string }; Returns: Json };
      customer_return_plan: {
        Args: { p_actor: string; p_lock: boolean; p_payload: Json };
        Returns: Json;
      };
      customer_return_post: {
        Args: { p_actor: string; p_id: string };
        Returns: undefined;
      };
      customer_return_source: {
        Args: { p_order_id?: string; p_sale_number?: number; p_source: string };
        Returns: Json;
      };
      damage_assembly_part: {
        Args: {
          p_actor_id: string;
          p_batch_id: string;
          p_note: string;
          p_quantity: number;
          p_variant_id: string;
        };
        Returns: Json;
      };
      decrement_stock_safe: {
        Args: {
          p_actor_id?: string;
          p_product_id: string;
          p_qty: number;
          p_reference_id?: string;
        };
        Returns: undefined;
      };
      default_store_id: { Args: Record<PropertyKey, never>; Returns: string };
      delete_customer_address: {
        Args: { p_id: string; p_user: string };
        Returns: undefined;
      };
      delete_store_role: {
        Args: { p_actor: string; p_role_id: string };
        Returns: undefined;
      };
      earn_require_change: {
        Args: { p_actor: string; p_reason: string };
        Returns: string;
      };
      earn_require_seller: {
        Args: { p_store: string; p_user: string };
        Returns: undefined;
      };
      delivery_cities: {
        Args: Record<PropertyKey, never>;
        Returns: {
          name: string;
          region: string;
          sort_order: number;
        }[];
      };
      delivery_cutoff_time: { Args: { p_store: string }; Returns: string };
      delivery_day_options: {
        Args: { p_method: string };
        Returns: {
          day: string;
          slots: Json;
        }[];
      };
      delivery_fee_for: {
        Args: { p_free_over: number; p_goods: number; p_price: number };
        Returns: number;
      };
      delivery_method_windows: {
        Args: Record<PropertyKey, never>;
        Returns: {
          method_id: string;
          promised_from: string;
          promised_to: string;
        }[];
      };
      delivery_slot_lead_minutes: { Args: { p_store: string }; Returns: number };
      delivery_slot_taken: {
        Args: { p_day: string; p_slot: string; p_store: string };
        Returns: number;
      };
      delivery_slots_enabled: { Args: { p_store: string }; Returns: boolean };
      recipient_orders_enabled: { Args: { p_store: string }; Returns: boolean };
      recipient_pays_enabled: { Args: { p_store: string }; Returns: boolean };
      delivery_working_weekdays: {
        Args: { p_store: string };
        Returns: number[];
      };
      edit_order: {
        Args: {
          p_actor: string;
          p_contact: Json;
          p_discount: number;
          p_fee: number;
          p_items: Json;
          p_order: string;
          p_set_fee: boolean;
          p_subtotal: number;
        };
        Returns: Json;
      };
      edit_order_with_delivery: {
        Args: {
          p_actor: string;
          p_city: string | null;
          p_contact: Json;
          p_discount: number;
          p_items: Json;
          p_method: string;
          p_order: string;
          p_subtotal: number;
        };
        Returns: Json;
      };
      edit_packed_order: {
        Args: {
          p_actor: string;
          p_discount: number;
          p_fee: number;
          p_items: Json;
          p_order: string;
          p_reason: string;
          p_set_fee: boolean;
          p_stock_reason: string;
          p_subtotal: number;
        };
        Returns: Json;
      };
      end_assembly_batch: {
        Args: { p_actor_id: string; p_batch_id: string; p_cancel: boolean };
        Returns: Json;
      };
      exchange_needs: { Args: { p_return: string }; Returns: Json };
      find_auth_user_id_by_email: {
        Args: { p_email: string };
        Returns: string;
      };
      find_auth_user_id_by_phone: {
        Args: { p_phone: string };
        Returns: string;
      };
      fulfil_reservation: {
        Args: {
          p_actor_id: string;
          p_final_payment?: number;
          p_payment_method?: string;
          p_reservation_id: string;
          p_seller_id?: string;
        };
        Returns: Json;
      };
      get_dashboard_summary: {
        Args: {
          p_compare_from: string;
          p_compare_to: string;
          p_from: string;
          p_to: string;
          p_tz?: string;
        };
        Returns: Json;
      };
      get_dead_stock_signals: {
        Args: { p_days?: number };
        Returns: {
          barcode: string;
          capital_tied_up: number;
          days_since_first_receipt: number;
          days_since_last_sale: number;
          on_hand: number;
          product_id: string;
          product_title: string;
          unit_cost: number;
          unit_of_measure: string;
          variant_id: string;
          variant_sku: string;
        }[];
      };
      get_loss_report: {
        Args: { p_from: string; p_to: string };
        Returns: {
          actor_id: string;
          kind: string;
          reason: string;
          units: number;
          value: number;
        }[];
      };
      get_low_stock_signals: {
        Args: { p_search?: string; p_status?: string };
        Returns: {
          available_quantity: number;
          barcode: string;
          on_hand: number;
          product_id: string;
          product_title: string;
          reserved_quantity: number;
          status: string;
          threshold: number;
          unit_of_measure: string;
          variant_id: string;
          variant_sku: string;
        }[];
      };
      get_margin_report: {
        Args: {
          p_category_id?: string;
          p_end_date: string;
          p_start_date: string;
        };
        Returns: {
          category_id: string;
          category_name: string;
          cogs: number;
          gross_margin: number;
          margin_percent: number;
          product_id: string;
          product_title: string;
          revenue: number;
          sku: string;
          units_sold: number;
          unpriced_units_out: number;
          variant_id: string;
        }[];
      };
      get_reorder_suggestions: {
        Args: {
          p_min_sales?: number;
          p_target_days?: number;
          p_window_days?: number;
        };
        Returns: {
          available_quantity: number;
          barcode: string;
          days_of_cover: number;
          has_enough_data: boolean;
          on_hand: number;
          product_id: string;
          product_title: string;
          reserved_quantity: number;
          sales_count: number;
          suggested_qty: number;
          supplier_contact: string;
          supplier_id: string;
          supplier_name: string;
          unit_of_measure: string;
          units_sold_window: number;
          variant_id: string;
          variant_sku: string;
          velocity: number;
        }[];
      };
      get_store_metrics_orders: {
        Args: { p_from: string; p_to: string };
        Returns: Json;
      };
      get_team_access: {
        Args: { p_user: string };
        Returns: {
          permissions: string[];
          role: string;
          store_role_id: string;
          store_role_name: string;
        }[];
      };
      has_permission: {
        Args: { p_permission: string; p_user: string };
        Returns: boolean;
      };
      header_store_id: { Args: Record<PropertyKey, never>; Returns: string };
      increment_stock: {
        Args: {
          p_actor_id?: string;
          p_product_id: string;
          p_qty: number;
          p_reference_id?: string;
        };
        Returns: undefined;
      };
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean };
      is_delivery_city: { Args: { p_name: string }; Returns: boolean };
      is_delivery_working_day: {
        Args: { p_day: string; p_store: string };
        Returns: boolean;
      };
      is_store_admin: { Args: { p_store_id: string }; Returns: boolean };
      jwt_store_id: { Args: Record<PropertyKey, never>; Returns: string };
      lock_courier_line: {
        Args: { p_actor_id: string; p_item_id: string; p_permission: string };
        Returns: Record<string, unknown>;
      };
      log_order_call: {
        Args: {
          p_actor: string;
          p_confirm: boolean;
          p_note?: string;
          p_order: string;
          p_outcome: string;
        };
        Returns: Json;
      };
      mark_courier_units_not_returned: {
        Args: { p_actor_id: string; p_item_id: string; p_quantity: number };
        Returns: Json;
      };
      next_store_counter: {
        Args: { p_counter_key: string; p_store_id: string };
        Returns: number;
      };
      order_address_json: { Args: { p_order: string }; Returns: Json };
      order_delivered_at: { Args: { p_order_id: string }; Returns: string };
      order_delivery_mark: {
        Args: { p_agreed: number; p_order: string };
        Returns: boolean;
      };
      order_item_paid_totals: {
        Args: { p_order: string };
        Returns: {
          item_id: string;
          paid_total: number;
        }[];
      };
      order_item_variants: {
        Args: { p_order_id: string };
        Returns: {
          item_id: string;
          line_total: number;
          quantity: number;
          track_stock: boolean;
          variant_id: string;
        }[];
      };
      order_items_taken_out: {
        Args: { p_order_id: string };
        Returns: {
          item_id: string;
          quantity: number;
        }[];
      };
      otp_ip_gate: {
        Args: { p_ip: string; p_max?: number; p_store_id: string };
        Returns: Json;
      };
      password_login_blocked_until: {
        Args: { p_phone: string; p_store_id: string };
        Returns: string;
      };
      password_login_record: {
        Args: { p_ok: boolean; p_phone: string; p_store_id: string };
        Returns: string;
      };
      place_manual_order: {
        Args: {
          p_actor: string;
          p_address?: Json;
          p_customer_name: string;
          p_customer_phone: string;
          p_delivery_address: string;
          p_delivery_fee?: number;
          p_items: Json;
          p_notes?: string;
          p_order_id: string;
          p_source: string;
          p_subtotal: number;
          p_user_id?: string;
          p_window?: Json;
        };
        Returns: string;
      };
      place_manual_order_with_delivery: {
        Args: {
          p_actor: string;
          p_address?: Json;
          p_city: string | null;
          p_customer_name: string;
          p_customer_phone: string;
          p_delivery_address: string;
          p_delivery_fee?: number;
          p_items: Json;
          p_method: string;
          p_notes?: string;
          p_order_id: string;
          p_schedule?: Json;
          p_source: string;
          p_subtotal: number;
          p_user_id?: string;
          p_window?: Json;
        };
        Returns: string;
      };
      place_order: {
        Args: {
          p_address?: Json;
          p_coupon_id?: string;
          p_customer_name: string;
          p_customer_phone: string;
          p_delivery_address: string;
          p_delivery_fee?: number;
          p_discount: number;
          p_items: Json;
          p_notes?: string;
          p_order_id: string;
          p_subtotal: number;
          p_total: number;
          p_user_id: string;
        };
        Returns: string;
      };
      place_recipient_order: {
        Args: {
          p_address?: Json;
          p_city?: string;
          p_coupon_id?: string;
          p_customer_name: string;
          p_customer_phone: string;
          p_delivery_address: string;
          p_delivery_fee?: number;
          p_discount: number;
          p_recipient: Json;
          p_items: Json;
          p_method?: string;
          p_notes?: string;
          p_order_id: string;
          p_schedule?: Json;
          p_subtotal: number;
          p_total: number;
          p_user_id: string;
        };
        Returns: string;
      };
      place_order_with_delivery: {
        Args: {
          p_address?: Json;
          p_city: string | null;
          p_coupon_id?: string;
          p_customer_name: string;
          p_customer_phone: string;
          p_delivery_address: string;
          p_delivery_fee?: number;
          p_discount: number;
          p_items: Json;
          p_method: string;
          p_notes?: string;
          p_order_id: string;
          p_schedule?: Json;
          p_subtotal: number;
          p_total: number;
          p_user_id: string;
        };
        Returns: string;
      };
      plan_assembly_batch: {
        Args: {
          p_actor_id: string;
          p_assignee_id: string;
          p_box_product_id: string;
          p_note: string;
          p_planned: number;
          p_ready_by: string;
        };
        Returns: Json;
      };
      plan_product_count: {
        Args: { p_store_id: string };
        Returns: number;
      };
      post_counter_sale: {
        Args: { p_payload_hash: string; p_sale: Json; p_session_user: string };
        Returns: Json;
      };
      post_goods_receipt: {
        Args: { p_actor_id: string; p_receipt_id: string };
        Returns: undefined;
      };
      post_pending_counter_sale: {
        Args: { p_id: string; p_session_user: string };
        Returns: Json;
      };
      post_return_by_exchange: {
        Args: { p_actor: string; p_return: string; p_sale_number: number };
        Returns: Json;
      };
      post_stocktake: {
        Args: {
          p_actor_id: string;
          p_confirmed_uncounted?: Json;
          p_stocktake_id: string;
        };
        Returns: undefined;
      };
      preview_customer_return: {
        Args: { p_actor: string; p_payload: Json };
        Returns: Json;
      };
      product_variant_availability_for: {
        Args: { p_product_ids: string[] };
        Returns: {
          available_quantity: number;
          product_id: string;
          variant_id: string;
        }[];
      };
      purge_store_data: { Args: { p_store_id: string }; Returns: Json };
      rbac_assert_team_change: {
        Args: {
          p_actor: string;
          p_new_role: string;
          p_new_store_role: string;
          p_old_role: string;
          p_old_store_role: string;
          p_user: string;
        };
        Returns: undefined;
      };
      rebuild_on_hand: {
        Args: { p_variant_id: string };
        Returns: {
          delta: number;
          previous_on_hand: number;
          repaired_on_hand: number;
          variant_id: string;
        }[];
      };
      receipt_cancel_average: {
        Args: { p_receipt_tx: string; p_variant_id: string };
        Returns: Record<string, unknown>;
      };
      receipt_line_landed_cost: {
        Args: { p_line_id: string };
        Returns: number;
      };
      receipt_line_landed_total: {
        Args: { p_line_id: string };
        Returns: number;
      };
      receive_courier_units: {
        Args: { p_actor_id: string; p_item_id: string; p_quantity: number };
        Returns: Json;
      };
      recompute_variant_cost: {
        Args: { p_from_date?: string; p_variant_id: string };
        Returns: undefined;
      };
      record_cash_count: {
        Args: { p_counts: Json; p_session_user: string };
        Returns: Json;
      };
      record_cash_movement: {
        Args: {
          p_amount: number;
          p_client_key: string;
          p_kind: string;
          p_person_id: string;
          p_reason: string;
          p_reservation_id: string;
          p_session_user: string;
        };
        Returns: Json;
      };
      record_counter_debt_entry: {
        Args: {
          p_amount: number;
          p_client_key?: string;
          p_customer_id: string;
          p_kind: string;
          p_method: string;
          p_reason: string;
          p_session_user: string;
        };
        Returns: Json;
      };
      record_courier_handover: {
        Args: {
          p_cash_amount: number;
          p_client_key: string;
          p_courier_id: string;
          p_note: string;
          p_orders: Json;
          p_session_user: string;
        };
        Returns: Json;
      };
      record_courier_out: {
        Args: {
          p_actor_id: string;
          p_order_id: string;
          p_refused: Json;
          p_store_id: string;
        };
        Returns: number;
      };
      record_order_transfer: {
        Args: {
          p_actor: string;
          p_amount: number;
          p_note?: string;
          p_order: string;
        };
        Returns: Json;
      };
      record_reservation_payment: {
        Args: {
          p_actor_id: string;
          p_amount: number;
          p_payment_method?: string;
          p_reservation_id: string;
        };
        Returns: Json;
      };
      reject_customer_return: {
        Args: { p_actor: string; p_id: string; p_reason: string };
        Returns: Json;
      };
      release_order_holds: {
        Args: { p_actor_id: string; p_order_id: string };
        Returns: number;
      };
      reopen_courier_handover: {
        Args: { p_id: string; p_reason: string; p_session_user: string };
        Returns: Json;
      };
      request_otp_code: {
        Args: {
          p_code_hash: string;
          p_cooldown_seconds?: number;
          p_max_per_day?: number;
          p_max_per_hour?: number;
          p_phone: string;
          p_store_id: string;
          p_store_max_per_day?: number;
          p_ttl_minutes?: number;
        };
        Returns: Json;
      };
      require_permission: {
        Args: { p_actor: string; p_permissions: string[] };
        Returns: string;
      };
      reserve_order_stock: {
        Args: { p_actor_id: string; p_order_id: string };
        Returns: undefined;
      };
      restock_legacy_order: {
        Args: {
          p_actor_id: string;
          p_note: string;
          p_order_id: string;
          p_store_id: string;
        };
        Returns: number;
      };
      reverse_cash_movement: {
        Args: { p_id: string; p_reason: string; p_session_user: string };
        Returns: Json;
      };
      reverse_counter_debt_entry: {
        Args: { p_entry_id: string; p_reason: string; p_session_user: string };
        Returns: Json;
      };
      reverse_goods_receipt: {
        Args: { p_actor_id: string; p_reason?: string; p_receipt_id: string };
        Returns: undefined;
      };
      revoke_user_sessions: { Args: { p_user_id: string }; Returns: number };
      save_bundle: {
        Args: { p_actor_id: string; p_payload: Json; p_product_id: string };
        Returns: string;
      };
      save_customer_address: {
        Args: { p_data: Json; p_id?: string; p_user: string };
        Returns: string;
      };
      save_delivery_method: {
        Args: { p_data: Json; p_id?: string };
        Returns: string;
      };
      save_store_role: {
        Args: {
          p_actor: string;
          p_description: string;
          p_name: string;
          p_permissions: string[];
          p_role_id: string;
        };
        Returns: Json;
      };
      search_products: {
        Args: { lang_code?: string; query_text: string };
        Returns: {
          description: string;
          id: string;
          price: number;
          rank: number;
          slug: string;
          title: string;
        }[];
      };
      set_default_customer_address: {
        Args: { p_id: string; p_user: string };
        Returns: undefined;
      };
      set_default_variant: {
        Args: { p_variant_id: string };
        Returns: undefined;
      };
      set_opening_cost: {
        Args: { p_cost: number; p_is_free?: boolean; p_variant_id: string };
        Returns: undefined;
      };
      set_order_courier_note: {
        Args: { p_courier: string; p_note: string; p_order: string };
        Returns: undefined;
      };
      set_order_delivery_fee: {
        Args: { p_actor: string; p_fee: number; p_order: string };
        Returns: {
          new_fee: number;
          old_fee: number;
          status: string;
          total_azn: number;
        }[];
      };
      confirm_order_with_window: {
        Args: {
          p_actor: string;
          p_day: string;
          p_end?: string;
          p_fee?: number;
          p_order: string;
          p_start?: string;
        };
        Returns: {
          delivery_fee_azn: number;
          new_status: string;
          old_fee: number | null;
          old_status: string;
          restocked_count: number;
          total_azn: number;
        }[];
      };
      set_order_delivery_window: {
        Args: {
          p_actor: string;
          p_day: string;
          p_end?: string;
          p_order: string;
          p_start?: string;
        };
        Returns: Json;
      };
      set_order_status: {
        Args: {
          p_actor: string;
          p_order: string;
          p_refused?: Json;
          p_status: Database["public"]["Enums"]["order_status"];
        };
        Returns: {
          delivery_fee_azn: number;
          new_status: string;
          old_status: string;
          restocked_count: number;
          total_azn: number;
        }[];
      };
      set_order_status_with_fee: {
        Args: {
          p_actor: string;
          p_fee: number;
          p_order: string;
          p_refused?: Json;
          p_status: Database["public"]["Enums"]["order_status"];
        };
        Returns: {
          delivery_fee_azn: number;
          new_fee: number;
          new_status: string;
          old_fee: number;
          old_status: string;
          restocked_count: number;
          total_azn: number;
        }[];
      };
      set_pickup_order_delivered: {
        Args: { p_actor: string; p_method: string; p_order: string };
        Returns: {
          delivery_fee_azn: number;
          new_status: string;
          old_status: string;
          restocked_count: number;
          total_azn: number;
        }[];
      };
      delivery_service_cost: {
        Args: { p_end_date: string; p_start_date: string };
        Returns: number;
      };
      hand_order_to_carrier: {
        Args: {
          p_actor: string;
          p_carrier_name?: string;
          p_cost?: number;
          p_order: string;
          p_tracking_ref?: string;
        };
        Returns: {
          delivery_fee_azn: number;
          new_status: string;
          old_status: string;
          restocked_count: number;
          total_azn: number;
        }[];
      };
      cancel_order: {
        Args: { p_actor: string; p_order: string; p_reason: string };
        Returns: {
          delivery_fee_azn: number;
          new_status: string;
          old_status: string;
          restocked_count: number;
          total_azn: number;
        }[];
      };
      cancel_failed_delivery: {
        Args: {
          p_actor: string;
          p_fault: string;
          p_order: string;
          p_reason?: string;
        };
        Returns: Json;
      };
      delivery_max_attempts: { Args: { p_store_id: string }; Returns: number };
      counter_lookup: {
        Args: { p_product_id?: string; p_query?: string };
        Returns: Json;
      };
      counter_catalog: { Args: never; Returns: Json };
      add_goods_receipt_line: {
        Args: {
          p_entry_id?: string;
          p_match_cost?: boolean;
          p_quantity: number;
          p_receipt_id: string;
          p_sort_order?: number;
          p_unit_cost?: number;
          p_variant_id: string;
        };
        Returns: Json;
      };
      copy_reversed_goods_receipt: {
        Args: { p_actor_id: string; p_receipt_id: string };
        Returns: Json;
      };
      goods_receipt_totals: {
        Args: { p_receipt_ids: string[] };
        Returns: {
          line_count: number;
          lines_cost: number;
          receipt_id: string;
          total_quantity: number;
        }[];
      };
      next_goods_receipt_number: { Args: never; Returns: string };
      last_purchase_costs: {
        Args: { p_variant_ids: string[] };
        Returns: {
          posted_at: string;
          unit_cost: number;
          variant_id: string;
        }[];
      };
      receipt_landed_costs: {
        Args: { p_receipt_id: string };
        Returns: {
          landed_unit_cost: number;
          line_id: string;
        }[];
      };
      reassign_courier_orders: {
        Args: {
          p_actor: string;
          p_from: string;
          p_orders?: string[];
          p_reason?: string;
          p_to: string;
        };
        Returns: Json;
      };
      record_delivery_attempt: {
        Args: {
          p_actor: string;
          p_next_date?: string;
          p_note?: string;
          p_order: string;
          p_reason: string;
        };
        Returns: Json;
      };
      redeliver_order: {
        Args: { p_actor: string; p_next_date?: string; p_order: string };
        Returns: {
          delivery_fee_azn: number;
          new_status: string;
          old_status: string;
          restocked_count: number;
          total_azn: number;
        }[];
      };
      self_delivery_enabled: { Args: { p_store_id: string }; Returns: boolean };
      set_self_delivered: {
        Args: {
          p_actor: string;
          p_method: string;
          p_order: string;
          p_refused?: Json;
        };
        Returns: {
          delivery_fee_azn: number;
          new_status: string;
          old_status: string;
          restocked_count: number;
          total_azn: number;
        }[];
      };
      set_product_stock_safe: {
        Args: {
          p_actor_id?: string;
          p_note?: string;
          p_product_id: string;
          p_reason?: string;
          p_target_stock: number;
        };
        Returns: number;
      };
      set_user_role: {
        Args: {
          p_actor: string;
          p_role: string;
          p_store_role_id?: string;
          p_user: string;
        };
        Returns: string;
      };
      set_variant_stock_safe: {
        Args: {
          p_actor_id?: string;
          p_note?: string;
          p_reason?: string;
          p_target_stock: number;
          p_variant_id: string;
        };
        Returns: number;
      };
      show_limit: { Args: Record<PropertyKey, never>; Returns: number };
      show_trgm: { Args: { "": string }; Returns: string[] };
      split_box_price: {
        Args: { p_list: number[]; p_price: number; p_qty: number[] };
        Returns: number[];
      };
      staff_earnings_enabled: { Args: { p_store_id: string }; Returns: boolean };
      start_cash_box: {
        Args: { p_counts: Json; p_session_user: string };
        Returns: Json;
      };
      stocktake_apply_costs: {
        Args: { p_moves: Json; p_stocktake_id: string };
        Returns: undefined;
      };
      stocktake_check_uncounted: {
        Args: { p_confirmed: Json; p_stocktake_id: string };
        Returns: Json;
      };
      stocktake_uncounted: {
        Args: { p_stocktake_id: string };
        Returns: {
          on_hand: number;
          sku: string;
          variant_id: string;
        }[];
      };
      stocktake_zone_key: { Args: { p_zone: string }; Returns: string };
      unaccent: { Args: { "": string }; Returns: string };
      update_reservation_price: {
        Args: {
          p_actor_id: string;
          p_agreed_price: number;
          p_reservation_id: string;
        };
        Returns: Json;
      };
      verify_stock_integrity: {
        Args: Record<PropertyKey, never>;
        Returns: {
          actual_value: number;
          check_name: string;
          details: string;
          diff: number;
          expected_value: number;
          sku: string;
          variant_id: string;
        }[];
      };
      void_counter_sale: {
        Args: { p_id: string; p_reason: string; p_session_user: string };
        Returns: Json;
      };
      void_order_transfer: {
        Args: {
          p_actor: string;
          p_order: string;
          p_reason: string;
          p_transfer: string;
        };
        Returns: Json;
      };
      waive_courier_owed: {
        Args: { p_actor_id: string; p_item_id: string; p_note: string };
        Returns: Json;
      };
      withdraw_counter_sale: {
        Args: { p_id: string; p_session_user: string };
        Returns: Json;
      };
      write_off_courier_debt: {
        Args: {
          p_amount: number;
          p_courier_id: string;
          p_reason: string;
          p_session_user: string;
        };
        Returns: Json;
      };
      write_sale_line_parts: {
        Args: {
          p_item_id: string;
          p_line_no: number;
          p_one_box_price: number;
          p_sale_id: string;
          p_store_id: string;
          p_variant_id: string;
        };
        Returns: undefined;
      };
    };
    Enums: {
      order_status:
        | "pending"
        | "phone_verified"
        | "preparing"
        | "ready_for_dispatch"
        | "shipped"
        | "delivery_failed"
        | "delivered"
        | "refused_at_delivery"
        | "cancelled";
      stock_movement_reason:
        | "goods_receipt"
        | "online_sale"
        | "counter_sale"
        | "customer_return"
        | "return_to_supplier"
        | "damage_write_off"
        | "stocktake_correction"
        | "manual_adjustment"
        | "opening_balance"
        | "assembly_consume"
        | "assembly_produce"
        | "assembly_break";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<
  keyof Database,
  "public"
>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      order_status: [
        "pending",
        "phone_verified",
        "preparing",
        "ready_for_dispatch",
        "shipped",
        "delivery_failed",
        "delivered",
        "refused_at_delivery",
        "cancelled",
      ],
      stock_movement_reason: [
        "goods_receipt",
        "online_sale",
        "counter_sale",
        "customer_return",
        "return_to_supplier",
        "damage_write_off",
        "stocktake_correction",
        "manual_adjustment",
        "opening_balance",
        "assembly_consume",
        "assembly_produce",
        "assembly_break",
      ],
    },
  },
} as const;
