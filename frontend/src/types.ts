export type StatusCode =
  | "GRIS_INFORMATIVO"
  | "AZUL_ATENDIDO"
  | "ROJO_VENCIDO"
  | "AMBAR_CRITICO_48H"
  | "SIN_PLAZO_CRITICO"
  | "REZAGO_SIN_PLAZO"
  | "PENDIENTE_SIN_PLAZO"
  | "VERDE_EN_TIEMPO";
export type Semaphore = {
  codigo: StatusCode;
  etiqueta: string;
  dias_habiles: number | null;
};
export type User = {
  username: string;
  role:
    | "Administrador"
    | "Oficialia_Despachador"
    | "Responsable_Area"
    | "Auditor";
  area: string;
  display_name: string;
};
export type Person = {
  correo_electronico?: string | null;
  id: number;
  nombre_normalizado: string;
  nombre_mostrar: string;
  cargo: string;
  dependencia_unidad: string;
  prefijo_oficio_frecuente: string;
  es_interno: boolean;
  activo: boolean;
  version: number;
};
export type Area = {
  correo_principal?: string | null;
  correos_cc?: string | null;
  clave: string;
  nombre: string;
  titular_nombre: string;
  analistas_sugeridos_json: string[];
};
export type Risk = "ESTANDAR" | "ALTO" | "CRITICO";
export type Config = {
  inhabiles?: string[];
  dias_rezago_sin_plazo?: number;
  today: string;
  timezone: string;
  business_calendar: string;
  areas: Area[];
};
export type Oficio = {
  nivel_riesgo: Risk;
  riesgo_manual: boolean;
  alerta_pospuesta_hasta: string | null;
  alerta_pospuesta_motivo: string | null;
  ultimo_recordatorio_at: string | null;
  recordatorios_count: number;
  falta_pdf_entrada: boolean;
  falta_acuse_respuesta: boolean;
  id: number;
  anio: number;
  folio_ssg: string;
  consecutivo_anual: number;
  numero_oficio: string;
  fecha_oficio: string;
  fecha_recepcion: string;
  naturaleza: "ORIGINAL" | "CC";
  requiere_respuesta: boolean;
  plazo_tipo: string;
  plazo_dias_habiles: number | null;
  fecha_limite_respuesta: string | null;
  dirigido_nombre: string;
  dirigido_cargo: string;
  firmante_nombre: string;
  firmante_cargo: string;
  copias_dirigido_json: { nombre: string; cargo: string }[];
  asunto: string;
  area_asignada: string;
  responsables_detalle: string;
  observaciones_fisicas: string;
  tiene_documento_entrada: boolean;
  documento_entrada_nombre: string | null;
  documento_entrada_disponible: boolean;
  estatus_atencion: string;
  nota_atencion: string | null;
  oficio_respuesta_numero: string | null;
  fecha_atencion: string | null;
  tiene_acuse_respuesta: boolean;
  acuse_respuesta_nombre: string | null;
  acuse_respuesta_disponible: boolean;
  version: number;
  created_at: string;
  updated_at: string;
  semaforo: Semaphore;
};
export type AlertCard = Pick<
  Oficio,
  | "id"
  | "folio_ssg"
  | "numero_oficio"
  | "area_asignada"
  | "responsables_detalle"
  | "asunto"
  | "semaforo"
  | "nivel_riesgo"
  | "version"
  | "fecha_recepcion"
  | "fecha_limite_respuesta"
  | "ultimo_recordatorio_at"
  | "recordatorios_count"
  | "alerta_pospuesta_hasta"
  | "falta_pdf_entrada"
  | "falta_acuse_respuesta"
  | "documento_entrada_disponible"
  | "acuse_respuesta_disponible"
>;
export type AlertCounts = {
  total: number;
  vencidos: number;
  criticos_48h: number;
  sin_plazo_critico: number;
  rezago_silencioso: number;
  atendidos: number;
  informativos: number;
  total_urgentes_campana: number;
  brecha_documental_entrada: number;
  brecha_documental_acuse: number;
};
export type Turn = {
  evento_id: number;
  id: number;
  folio_ssg: string;
  numero_oficio: string;
  area: string;
  timestamp: string;
};
export type AlertSummary = AlertCounts & {
  grupos: Record<string, AlertCard[]>;
  contador_por_vencer: number;
  fecha_referencia: string;
  agrupado_por_area: Record<string, AlertCounts>;
  alertas_activas: AlertCard[];
  brechas: AlertCard[];
  ultimo_turno_urgente: Turn | null;
};
export type Holiday = {
  id: number;
  fecha: string;
  descripcion: string;
  activo: boolean;
};
export type DocKind = "entrada" | "acuse";
export type Audit = {
  id: number;
  actor_username: string;
  action: string;
  entity_type: string;
  entity_id: string;
  created_at: string;
  before_json: Record<string, unknown> | null;
  after_json: Record<string, unknown> | null;
};
