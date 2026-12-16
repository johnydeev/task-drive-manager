// Tipos centrales del dominio. Coinciden con la estructura de columnas de la Google Sheet.

export type Rol = "admin" | "supervisor";

export type EstadoTarea =
  | "Sin asignar"
  | "Asignada"
  | "Aceptada"
  | "En Proceso"
  | "En Revisión"
  | "Objetada"
  | "Realizada";

export type Prioridad = "Alta" | "Media" | "Baja";

export interface Edificio {
  nombre: string;
  cuit?: string | null;
}

export interface Dpto {
  idDpto: string;
  /** Unidad funcional. Puede venir vacía si todavía no se cargó en la planilla. */
  uf: string;
  dpto: string;
  edificioRef: string;
}

export interface Usuario {
  email: string;
  nombre: string;
  rol: Rol;
  activo: boolean;
  creadoEn: string; // ISO datetime
  actualizadoEn?: string; // ISO datetime — última modificación (rol/activo)
  firmaUrl?: string; // URL de la firma en Drive, para estampar en el PDF de visita
}

// Estructura de una tarea según hoja "Ingreso de Pendiente".
// El rowId es interno (índice de fila en la Sheet) — no se expone al usuario.
export interface Tarea {
  rowId: string; // timestamp ISO generado al crear, primera columna
  rowNumber?: number; // número de fila en la Sheet (para updates)
  objetivo: string;
  fechaInicio: string; // ISO date
  fechaEstimada: string; // ISO date
  edificio: string;
  edificioCuit?: string; // FK estable a _Consorcios (col edificio_cuit); se resuelve por nombre
  parteComun: boolean;
  dpto: string; // si parteComun=true, valor = "Parte Común"
  informe: string;
  comentarioEnProceso?: string;
  comentarioRealizado?: string;
  imagenes: string[];    // URLs públicas de Drive
  videos: string[];      // URLs públicas de Drive
  documentos: string[];  // URLs públicas de Drive (PDFs adjuntos: facturas, presupuestos, planos)
  reporteUrl?: string;   // URL del PDF de reporte generado por la app
  proveedor?: string;
  estado: EstadoTarea;
  presupuesto?: number;
  fechaRealizado?: string; // ISO date
  prioridad: Prioridad;
  supervisor: string; // email del usuario que la creó/asignó
  creadoEn?: string; // ISO datetime — auditoría (header creado_en). Backfill = rowId.
  actualizadoEn?: string; // ISO datetime — auditoría (header actualizado_en).
  asignadoA?: string;      // email del responsable de ejecución (FK Usuarios). Vacío = Sin asignar
  asignadaEn?: string;     // ISO datetime — cuándo asignó el admin
  aceptadaEn?: string;     // ISO datetime — cuándo aceptó el asignado
  revisionEn?: string;     // ISO datetime — arranca el reloj de 72 h
  realizadaEn?: string;    // ISO datetime — cierre a mano (distinto de fechaRealizado)
  comentarioRevision?: string; // lo escribe el asignado al mandar a revisar
  notaObjecion?: string;   // motivo de la objeción del admin
  objetadaEn?: string;     // ISO datetime — cuándo se objetó
}

// DTO para crear una tarea desde el cliente.
// El cliente genera el rowId (timestamp ISO) para vincular la tarea con su carpeta en Drive
// desde la primera subida de archivos; el server lo respeta si viene, o lo genera si no.
export type TareaNuevaInput = Omit<
  Tarea,
  "rowId" | "rowNumber" | "comentarioEnProceso" | "comentarioRealizado" | "fechaRealizado" | "supervisor" | "reporteUrl" | "estado"
> & {
  rowId?: string;
  // El estado no se elige al crear: nace "Sin asignar" (default del server) y avanza
  // por el ciclo de vida. Opcional para no obligar al form a proveerlo.
  estado?: EstadoTarea;
  imagenes?: string[];
  videos?: string[];
  documentos?: string[];
};

// DTO para edición (todos los campos opcionales excepto rowId).
export type TareaUpdateInput = Partial<Omit<Tarea, "rowId" | "rowNumber">> & {
  rowId: string;
};

export interface Configuracion {
  maxImagenes: number;
  maxVideos: number;
  maxDocumentos: number;
  maxSizeImagenMB: number;
  maxSizeVideoMB: number;
  maxSizePdfMB: number;
  // Membrete de los informes por edificio. Vive en la hoja Configuracion para que cada
  // despliegue cargue su propia marca sin tocar el código. Vacío = no se dibuja.
  membreteNombre: string;
  membreteEmail: string;
  membreteDireccion: string;
  membreteTelefono: string;
  membreteLogoUrl: string;
}

export const CONFIGURACION_DEFAULT: Configuracion = {
  maxImagenes: 10,
  maxVideos: 3,
  maxDocumentos: 5,
  maxSizeImagenMB: 10,
  maxSizeVideoMB: 100,
  maxSizePdfMB: 20,
  membreteNombre: "",
  membreteEmail: "",
  membreteDireccion: "",
  membreteTelefono: "",
  membreteLogoUrl: "",
};

// Tarea pendiente de sync (vive en IndexedDB).
export interface TareaPendiente extends TareaNuevaInput {
  localId: string;
  pendingSync: boolean;
  createdAt: string; // ISO datetime
  retries: number; // informativo: intentos de red fallidos. Sin tope.
  sheetRowId?: string; // se setea al sincronizar
  errorMsg?: string; // rechazo del server: queda fuera del sync automático hasta Reintentar
}

// =====================================================
// Directivas y asignaciones (feature "Edificios")
// =====================================================

// Directiva: indicación puntual que el admin asigna a un integrante (independiente de
// edificio). Distinta de la Tarea (trabajo de proveedor en un edificio).
// "Cerrada" es un estado DERIVADO (Realizada + 72h sin objeción); nunca se persiste.
export type DirectivaEstado = "Asignada" | "Aceptada" | "Realizada" | "Cerrada";

export interface Directiva {
  id: string; // timestamp ISO, id estable
  descripcion: string;
  fecha: string; // fecha a cumplir (ISO date)
  asignadoA: string; // email del asignado
  creadoPor: string; // email del admin creador
  creadoEn: string; // ISO datetime
  estado: DirectivaEstado;
  aceptadaEn?: string; // cuándo el operario aceptó
  realizadaEn?: string; // cuándo cerró con nota (arranca el reloj de 72h)
  notaCierre?: string; // bitácora de cierre del operario
  objetadaEn?: string; // última objeción del admin
  notaObjecion?: string; // motivo de la última objeción
  actualizadoEn?: string; // ISO datetime — última mutación de estado
}

export interface DirectivaNuevaInput {
  descripcion: string;
  fecha: string;
  asignadoA: string;
}

export interface DirectivaPatchInput {
  id: string;
  accion: "aceptar" | "cerrar" | "objetar";
  nota?: string;
}

// Asignación organizativa usuario↔edificio (informativa, no restringe nada).
export interface Asignacion {
  email: string;
  edificio: string;
}

// =====================================================
// Visitas de control por edificio
// =====================================================

// Los 9 datos del consorcio que encabezan el formulario. Se guardan por edificio
// (hoja EdificioFicha) para precargar la próxima visita, y se sobrescriben en cada una.
export interface EdificioFicha {
  edificio: string;
  seguroPoliza: string;
  ascensores: string;
  fumigacion: string;
  empresaMatafuegoVenc: string;
  encargado: string;
  calderaTermotanque: string;
  empresaLimpieza: string;
  horarioTrabajo: string;
  encargadoLimpiezaHs: string;
  actualizadoEn?: string;
}

export const EDIFICIO_FICHA_VACIA: Omit<EdificioFicha, "edificio"> = {
  seguroPoliza: "",
  ascensores: "",
  fumigacion: "",
  empresaMatafuegoVenc: "",
  encargado: "",
  calderaTermotanque: "",
  empresaLimpieza: "",
  horarioTrabajo: "",
  encargadoLimpiezaHs: "",
};

// Fila de la hoja Visitas: es el ÍNDICE del historial, no los datos del formulario
// (esos viven dentro del PDF).
export interface Visita {
  id: string; // timestamp ISO
  edificio: string;
  fecha: string; // ISO date, la pone el server (día de emisión)
  pdfUrl: string;
  supervisor: string; // email
  creadoEn: string;
}

// Lo que manda el formulario. Nada de esto se guarda en columnas salvo el edificio.
export interface VisitaNuevaInput {
  edificio: string;
  ficha: Partial<Omit<EdificioFicha, "edificio" | "actualizadoEn">>;
  controles: Record<string, "Realizada" | "No realizada">;
  informeGeneral?: string;
  fotos: string[]; // URLs de Drive ya subidas
}

// =====================================================
// Notificaciones push
// =====================================================

// Una suscripción Web Push = un dispositivo de un usuario. Hoja `Suscripciones`.
export interface Suscripcion {
  id: string;
  email: string; // minúsculas
  endpoint: string; // único por suscripción
  p256dh: string;
  auth: string;
  userAgent: string;
  creadoEn: string;
}

// Lo que viaja en el payload del push y muestra el Service Worker.
export interface Aviso {
  titulo: string;
  cuerpo: string;
  url: string; // ruta dentro de la app; el SW la abre al tocar
  tag?: string; // agrupa/reemplaza en el sistema
}

export type TipoAviso =
  | "asignar"
  | "revisar"
  | "objetar"
  | "recordatorio-revision"
  | "recordatorio-mias";

// Fila de la hoja Avisos: lo que muestra la campana.
export interface AvisoGuardado extends Aviso {
  id: string;
  email: string;
  tipo: TipoAviso;
  creadoEn: string;
  leidoEn: string | null;
}
