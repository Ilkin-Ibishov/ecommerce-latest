-- Storefront themes (docs/design-notes/storefront-themes.md, owner 2026-12-23): each store picks the look of its
-- shop window. 'd' is today's design D, the free default for every store; 'bayram' is the free gift and
-- celebration theme. A theme changes the look only. Existing stores keep 'd' through the default, so their
-- shop windows look the same after this migration; an empty database gets the same default.
alter table public.site_settings
  add column storefront_theme text not null default 'd'
  constraint site_settings_storefront_theme_check check (storefront_theme in ('d', 'bayram'));
