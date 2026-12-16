import { readRangeFromSpreadsheet } from "./sheets-client";
import { getConsorciosSheetId } from "./google-auth";
import { isDemoMode } from "./demo-mode";
import { getDemoEdificios } from "./demo-data";
import { buildHeaderMap } from "./sheets/headers";

export interface Consorcio {
  nombre: string; // NOMBRE CANÓNICO
  cuit: string | null; // CUIT
  nombresAlternativos: string[]; // NOMBRES ALTERNATIVOS (+ ALIAS si la hoja lo tiene), separados por "|"
}

// Parte un campo con nombres separados por "|" en una lista limpia.
function splitAlternativos(...campos: (string | undefined)[]): string[] {
  return campos
    .flatMap((c) => (c ?? "").split("|"))
    .map((s) => s.trim())
    .filter((s) => s !== "");
}

const COL_NOMBRE = "nombre canonico";
const ALIAS_NOMBRE = ["nombre"];

// ACTIVO vacío cuenta como activo: las altas que hace ia-drive-doc-processor solo escriben
// A:C, y un consorcio nuevo tiene que aparecer sin que nadie tilde nada.
function isActive(valor: string): boolean {
  return valor.trim().toUpperCase() !== "FALSE";
}

// Mapea _Consorcios (con su fila de encabezados) a Consorcios activos. Las columnas se
// ubican por el NOMBRE del encabezado, no por posición: A:C los mantiene el otro sistema y
// ACTIVO es una columna nuestra que ya cambió de lugar una vez (estaba prevista en la E y
// quedó en la D, y la app leía la E vacía: ningún consorcio se daba de baja).
export function rowsToConsorcios(rows: string[][]): Consorcio[] {
  if (rows.length === 0) return [];
  const [header = [], ...datos] = rows;
  const h = buildHeaderMap(header);
  // Sin el encabezado del nombre no hay de dónde leer: mejor fallar fuerte (y caer al cache
  // viejo si lo hay) que devolver cero consorcios y rechazar todas las tareas.
  if (h.index(COL_NOMBRE, ALIAS_NOMBRE) === -1) {
    throw new Error('_Consorcios: falta el encabezado "NOMBRE CANÓNICO" en la fila 1');
  }
  const nombreDe = (r: string[]) => h.get(r, COL_NOMBRE, ALIAS_NOMBRE).trim();
  return datos
    .filter((r) => nombreDe(r) !== "" && isActive(h.get(r, "activo")))
    .map((r) => ({
      nombre: nombreDe(r),
      cuit: h.get(r, "cuit").trim() || null,
      nombresAlternativos: splitAlternativos(h.get(r, "nombres alternativos"), h.get(r, "alias")),
    }));
}

interface CacheEntry {
  data: Consorcio[];
  expires: number;
  stale: Consorcio[];
}

const TTL_MS = 5 * 60 * 1000;
let cache: CacheEntry | null = null;

export function _resetCache(opts?: { keepStale?: boolean }) {
  if (opts?.keepStale && cache) {
    cache = { ...cache, expires: 0 };
  } else {
    cache = null;
  }
}

export async function getConsorciosActivos(): Promise<Consorcio[]> {
  if (isDemoMode()) {
    return getDemoEdificios().map((e) => ({ nombre: e.nombre, cuit: null, nombresAlternativos: [] }));
  }

  if (cache && cache.expires > Date.now()) {
    return cache.data;
  }

  try {
    const rows = await readRangeFromSpreadsheet(getConsorciosSheetId(), "_Consorcios!A1:F");
    const data = rowsToConsorcios(rows);

    cache = { data, expires: Date.now() + TTL_MS, stale: data };
    return data;
  } catch (err) {
    if (cache?.stale && cache.stale.length > 0) {
      console.warn("[consorcios] usando stale cache, falló la lectura:", err);
      return cache.stale;
    }
    throw err;
  }
}
