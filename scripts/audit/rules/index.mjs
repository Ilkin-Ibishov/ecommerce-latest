// Rule order is the report order. One file per rule; each default-exports { id, why, run(files) }.
import r_ledger_only_stock_writes from './ledger-only-stock-writes.mjs';
import r_rls_on_new_tables from './rls-on-new-tables.mjs';
import r_no_silent_skips_in_migrations from './no-silent-skips-in-migrations.mjs';
import r_no_has_variants_flag from './no-has-variants-flag.mjs';
import r_no_customer_industry_naming from './no-customer-industry-naming.mjs';
import r_reservations_are_not_movements from './reservations-are-not-movements.mjs';
import r_on_hand_repair_setting_isolation from './on-hand-repair-setting-isolation.mjs';
import r_no_direct_variant_costs_writes from './no-direct-variant-costs-writes.mjs';
import r_no_cost_column_on_staff_tables from './no-cost-column-on-staff-tables.mjs';
import r_no_private_columns_on_anon_grants from './no-private-columns-on-anon-grants.mjs';
import r_no_expected_quantity_on_staff_endpoints from './no-expected-quantity-on-staff-endpoints.mjs';
import r_security_definer_service_role_privileges from './security-definer-service-role-privileges.mjs';
import r_no_client_insert_policy_on_stock_movements from './no-client-insert-policy-on-stock-movements.mjs';
import r_stocktake_mutations_check_draft_status from './stocktake-mutations-check-draft-status.mjs';
import r_no_on_hand_reads_on_storefront from './no-on-hand-reads-on-storefront.mjs';
import r_no_sensitive_columns_in_exposed_views from './no-sensitive-columns-in-exposed-views.mjs';
import r_no_client_writes_on_counter_sale_payments from './no-client-writes-on-counter-sale-payments.mjs';
import r_post_counter_sale_writes_payments from './post-counter-sale-writes-payments.mjs';
import r_no_non_tracked_variant_movements from './no-non-tracked-variant-movements.mjs';
import r_signals_have_one_derivation from './signals-have-one-derivation.mjs';
import r_no_undispatched_notification_type from './no-undispatched-notification-type.mjs';
import r_i18n_keys_exist_in_dictionaries from './i18n-keys-exist-in-dictionaries.mjs';
import r_no_auth_metadata_role_reads from './no-auth-metadata-role-reads.mjs';
import r_admin_client_allow_list from './admin-client-allow-list.mjs';
import r_role_written_only_by_users_route from './role-written-only-by-users-route.mjs';
import r_m4b_no_functions_on_stock_or_sales from './m4b-no-functions-on-stock-or-sales.mjs';
import r_no_client_grants_on_admin_inbox_seen from './no-client-grants-on-admin-inbox-seen.mjs';
import r_delivery_fee_azn_writers from './delivery-fee-azn-writers.mjs';
import r_total_azn_writers from './total-azn-writers.mjs';
import r_no_coalesce_delivery_fee from './no-coalesce-delivery-fee.mjs';
import r_delivery_fee_single_source from './delivery-fee-single-source.mjs';
import r_orders_status_writers from './orders-status-writers.mjs';
import r_no_raw_req_body_destructure from './no-raw-req-body-destructure.mjs';
import r_no_supabase_from_in_pages from './no-supabase-from-in-pages.mjs';
import r_no_client_table_writes from './no-client-table-writes.mjs';
import r_no_column_hint_embeds from './no-column-hint-embeds.mjs';
import r_admin_routes_in_openapi from './admin-routes-in-openapi.mjs';
import r_control_plane_types_match_schema from './control-plane-types-match-schema.mjs';
import r_no_role_name_checks from './no-role-name-checks.mjs';
import r_report_rpcs_store_filter from './report-rpcs-store-filter.mjs';
import r_no_unbounded_fetch from './no-unbounded-fetch.mjs';
import r_stored_json_goes_through_safe_storage from './stored-json-goes-through-safe-storage.mjs';

export const checks = [
  r_ledger_only_stock_writes,
  r_rls_on_new_tables,
  r_no_silent_skips_in_migrations,
  r_no_has_variants_flag,
  r_no_customer_industry_naming,
  r_reservations_are_not_movements,
  r_on_hand_repair_setting_isolation,
  r_no_direct_variant_costs_writes,
  r_no_cost_column_on_staff_tables,
  r_no_private_columns_on_anon_grants,
  r_no_expected_quantity_on_staff_endpoints,
  r_security_definer_service_role_privileges,
  r_no_client_insert_policy_on_stock_movements,
  r_stocktake_mutations_check_draft_status,
  r_no_on_hand_reads_on_storefront,
  r_no_sensitive_columns_in_exposed_views,
  r_no_client_writes_on_counter_sale_payments,
  r_post_counter_sale_writes_payments,
  r_no_non_tracked_variant_movements,
  r_signals_have_one_derivation,
  r_no_undispatched_notification_type,
  r_i18n_keys_exist_in_dictionaries,
  r_no_auth_metadata_role_reads,
  r_admin_client_allow_list,
  r_role_written_only_by_users_route,
  r_m4b_no_functions_on_stock_or_sales,
  r_no_client_grants_on_admin_inbox_seen,
  r_delivery_fee_azn_writers,
  r_total_azn_writers,
  r_no_coalesce_delivery_fee,
  r_delivery_fee_single_source,
  r_orders_status_writers,
  r_no_raw_req_body_destructure,
  r_no_supabase_from_in_pages,
  r_no_client_table_writes,
  r_no_column_hint_embeds,
  r_admin_routes_in_openapi,
  r_control_plane_types_match_schema,
  r_no_role_name_checks,
  r_report_rpcs_store_filter,
  r_no_unbounded_fetch,
  r_stored_json_goes_through_safe_storage,
];
