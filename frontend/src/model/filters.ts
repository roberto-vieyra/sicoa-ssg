export const initialFilters = {
  q: "",
  estado: "por_atender",
  area: "",
  nivel_riesgo: "",
  doc_status: "todos",
  naturaleza: "todos",
  sort_by: "recepcion_desc",
  fecha_desde: "",
  fecha_hasta: "",
  semaforo: "",
};
export type Filters = typeof initialFilters;
