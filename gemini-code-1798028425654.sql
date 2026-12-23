SELECT
  k AS cle,
  CASE WHEN jsonb_typeof(v) = 'array' THEN jsonb_array_length(v) ELSE NULL END AS nb_elements,
  updated_by,
  updated_at
FROM public.mi_store
ORDER BY k;