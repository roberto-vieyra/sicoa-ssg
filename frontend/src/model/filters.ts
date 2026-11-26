export const initialFilters = {
  q: "",
  area: "",
  nivel_riesgo: "",
  doc_status: "todos",
  naturaleza: "todos",
  sort_by: "consecutivo_desc",
  fecha_desde: "",
  fecha_hasta: "",
  semaforo: "",
};
export type Filters = typeof initialFilters;
