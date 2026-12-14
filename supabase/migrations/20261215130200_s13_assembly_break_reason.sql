-- S13 gift boxes (design note §Data): breaking prepared boxes back into parts gets its own movement reason, so the
-- loss report can tell it from preparing (assembly_consume, assembly_produce). Adding an enum value changes no row.
ALTER TYPE public.stock_movement_reason ADD VALUE 'assembly_break';
