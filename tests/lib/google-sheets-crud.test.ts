import { describe, it, expect, vi, beforeEach } from "vitest";

// Spies estables (hoisted) para el cliente de Sheets. getSheets() memoiza el objeto,
// pero como estos spies son estables, todas las funciones comparten los mismos.
const { valuesGet, valuesUpdate, valuesAppend, spreadsheetsGet, batchUpdate } = vi.hoisted(() => ({
  valuesGet: vi.fn(),
  valuesUpdate: vi.fn(),
  valuesAppend: vi.fn(),
  spreadsheetsGet: vi.fn(),
  batchUpdate: vi.fn(),
}));

vi.mock("googleapis", () => ({
  google: {
    sheets: () => ({
      spreadsheets: {
        values: { get: valuesGet, update: valuesUpdate, append: valuesAppend },
        get: spreadsheetsGet,
        batchUpdate,
      },
    }),
  },
}));
vi.mock("@/lib/google-auth", () => ({ getGoogleAuth: () => ({}), getSheetId: () => "sheet-id" }));
vi.mock("@/lib/demo-mode", () => ({ isDemoMode: () => false }));

import {
  getTareas,
  appendTarea,
  updateTarea,
  deleteTarea,
  getUsuarios,
  setUsuarioActivo,
  appendUsuario,
  getConfiguracion,
  getConfigValor,
  setConfigValor,
  updateConfiguracion,
  resetConfigCache,
  getDptos,
  getEdificios,
} from "@/lib/google-sheets";
import { resetSheetsCache } from "@/lib/sheets/core";

// Devuelve las filas segun el range pedido; el resto vacio.
function mockRanges(byRange: Record<string, string[][]>) {
  valuesGet.mockImplementation(({ range }: { range: string }) =>
    Promise.resolve({ data: { values: byRange[range] ?? [] } })
  );
}

const ROW_ID = "2026-07-16T10:00:00.000Z";
// Header de Tareas con los nombres (snake_case) en las posiciones que usa tareaRow.
// La lectura por header no necesita que las columnas sean contiguas.
const HEADER_22 = (() => {
  const h = new Array(22).fill("");
  h[0] = "id"; h[1] = "objetivo"; h[2] = "fecha_inicio"; h[3] = "fecha_estimada";
  h[4] = "edificio"; h[5] = "parte_comun"; h[6] = "dpto"; h[7] = "informe";
  h[17] = "estado"; h[20] = "prioridad"; h[21] = "supervisor";
  return h;
})();
// Fila de tarea valida (col A = rowId). Solo llenamos lo necesario para el mapping.
const tareaRow = (rowId: string, edificio = "Edif A", estado = "Sin asignar") => {
  const r = new Array(22).fill("");
  r[0] = rowId; r[1] = "obj"; r[2] = "2026-07-16"; r[3] = "2026-07-20";
  r[4] = edificio; r[5] = "FALSE"; r[6] = "1A"; r[7] = "informe";
  r[17] = estado; r[20] = "Media"; r[21] = "sup@x.com";
  return r as string[];
};

beforeEach(() => {
  valuesGet.mockReset();
  valuesUpdate.mockReset().mockResolvedValue({});
  valuesAppend.mockReset().mockResolvedValue({});
  spreadsheetsGet.mockReset();
  batchUpdate.mockReset().mockResolvedValue({});
});

describe("getTareas — sin cierre automático", () => {
  it("una tarea En Revisión con revision_en viejo se lee En Revisión (el cierre es humano)", async () => {
    const header = new Array(24).fill("");
    header[0] = "id"; header[1] = "objetivo"; header[2] = "fecha_inicio"; header[3] = "fecha_estimada";
    header[4] = "edificio"; header[5] = "parte_comun"; header[6] = "dpto"; header[7] = "informe";
    header[17] = "estado"; header[20] = "prioridad"; header[21] = "supervisor";
    header[22] = "asignado_a"; header[23] = "revision_en";
    const viejo = new Date(Date.now() - 4 * 24 * 3600 * 1000).toISOString(); // hace 4 días
    const row = new Array(24).fill("");
    row[0] = ROW_ID; row[1] = "obj"; row[2] = "2026-07-16"; row[3] = "2026-07-20";
    row[4] = "Edif A"; row[5] = "FALSE"; row[6] = "1A"; row[7] = "informe";
    row[17] = "En Revisión"; row[20] = "Media"; row[21] = "sup@x.com";
    row[22] = "juan@x.com"; row[23] = viejo;
    mockRanges({ "Tareas!A:AD": [header, row], "TareaArchivos!A:F": [] });
    const ts = await getTareas();
    expect(ts).toHaveLength(1);
    expect(ts[0].estado).toBe("En Revisión");
  });
});

describe("getTareas (real)", () => {
  it("parsea filas validas (ignorando header/basura) y aplica filtros", async () => {
    mockRanges({
      "Tareas!A:AD": [
        HEADER_22, // fila 1 = header
        tareaRow(ROW_ID, "Edif A"),
        tareaRow("2026-07-16T11:00:00.000Z", "Edif B"),
      ],
    });
    const all = await getTareas();
    expect(all).toHaveLength(2);
    const soloA = await getTareas({ edificio: "Edif A" });
    expect(soloA).toHaveLength(1);
    expect(soloA[0].rowId).toBe(ROW_ID);
    expect(soloA[0].rowNumber).toBe(2); // fila real en la Sheet (1-indexed)
  });
});

describe("appendTarea (real)", () => {
  it("escribe con update en la proxima fila libre (A:V), no con append", async () => {
    mockRanges({ "Tareas!A1:AD1": [HEADER_22], "Tareas!A:A": [["h"], ["x"], ["y"]] }); // 3 filas -> nextRow = 4
    const tarea = await appendTarea(
      {
        rowId: ROW_ID, objetivo: "obj", fechaInicio: "2026-07-16", fechaEstimada: "2026-07-20",
        edificio: "Edif A", parteComun: false, dpto: "1A", informe: "x",
        estado: "Sin asignar", prioridad: "Media",
        imagenes: [], videos: [], documentos: [],
      },
      "sup@x.com"
    );
    expect(valuesAppend).not.toHaveBeenCalled();
    expect(valuesUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ range: "Tareas!A4:V4" })
    );
    expect(tarea.rowId).toBe(ROW_ID);
    expect(tarea.rowNumber).toBe(4);
    expect(tarea.supervisor).toBe("sup@x.com");
  });
});

describe("appendTarea (real) — concurrencia", () => {
  it("dos altas concurrentes caen en filas distintas (lock por hoja)", async () => {
    vi.stubEnv("SHEETS_CACHE_TTL_MS", "30000");
    resetSheetsCache();
    try {
      // A:A crece una fila por cada escritura, como en la Sheet real.
      let filasA = [["h"], ["x"]];
      valuesGet.mockImplementation(({ range }: { range: string }) =>
        Promise.resolve({ data: { values: range === "Tareas!A:A" ? filasA : [HEADER_22] } })
      );
      valuesUpdate.mockImplementation(async () => {
        filasA = [...filasA, ["nueva"]];
        return {};
      });
      const base = {
        objetivo: "obj", fechaInicio: "2026-07-16", fechaEstimada: "", edificio: "Edif A",
        parteComun: false, dpto: "1A", informe: "x", estado: "Sin asignar" as const,
        prioridad: "Media" as const, imagenes: [], videos: [], documentos: [],
      };
      const [t1, t2] = await Promise.all([
        appendTarea({ ...base, rowId: "2026-07-16T10:00:00.000Z" }, "sup@x.com"),
        appendTarea({ ...base, rowId: "2026-07-16T10:00:01.000Z" }, "sup@x.com"),
      ]);
      expect([t1.rowNumber, t2.rowNumber].sort()).toEqual([3, 4]);
    } finally {
      vi.unstubAllEnvs();
      resetSheetsCache();
    }
  });
});

describe("updateTarea (real)", () => {
  it("mergea sobre la tarea existente y escribe en su fila", async () => {
    mockRanges({
      "Tareas!A:AD": [HEADER_22, tareaRow(ROW_ID, "Edif A", "Sin asignar")],
      "Tareas!A1:AD1": [HEADER_22],
    });
    const updated = await updateTarea({ rowId: ROW_ID, estado: "Realizada" });
    expect(updated.estado).toBe("Realizada");
    expect(updated.edificio).toBe("Edif A"); // preservado del current
    expect(valuesUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ range: "Tareas!A2:V2" })
    );
  });

  it("con el cache encendido, la lectura posterior a la escritura ve el dato nuevo", async () => {
    // Criterio 2 del spec de cache: lo que escribe la app se ve al instante, sin esperar el TTL.
    vi.stubEnv("SHEETS_CACHE_TTL_MS", "30000");
    resetSheetsCache();
    try {
      let estadoEnHoja = "Sin asignar";
      valuesGet.mockImplementation(({ range }: { range: string }) => {
        const byRange: Record<string, string[][]> = {
          "Tareas!A:AD": [HEADER_22, tareaRow(ROW_ID, "Edif A", estadoEnHoja)],
          "Tareas!A1:AD1": [HEADER_22],
        };
        return Promise.resolve({ data: { values: byRange[range] ?? [] } });
      });
      // Simula a Google: la escritura cambia lo que devuelve la próxima lectura.
      valuesUpdate.mockImplementation(async () => {
        estadoEnHoja = "Realizada";
        return {};
      });

      expect((await getTareas())[0].estado).toBe("Sin asignar");
      const llamadasAntes = valuesGet.mock.calls.length;
      expect((await getTareas())[0].estado).toBe("Sin asignar"); // cache: no relee
      expect(valuesGet.mock.calls.length).toBe(llamadasAntes);

      await updateTarea({ rowId: ROW_ID, estado: "Realizada" });
      expect((await getTareas())[0].estado).toBe("Realizada"); // invalidado por la escritura
    } finally {
      vi.unstubAllEnvs();
      resetSheetsCache();
    }
  });

  it("lanza si la tarea no existe", async () => {
    mockRanges({ "Tareas!A:AD": [] });
    await expect(updateTarea({ rowId: "no-existe", estado: "Realizada" })).rejects.toThrow();
  });
});

describe("deleteTarea (real)", () => {
  it("borra la fila con batchUpdate/deleteDimension usando el gid", async () => {
    mockRanges({ "Tareas!A:AD": [HEADER_22, tareaRow(ROW_ID)] });
    spreadsheetsGet.mockResolvedValue({
      data: { sheets: [{ properties: { sheetId: 999, title: "Tareas" } }] },
    });
    await deleteTarea(ROW_ID);
    const arg = batchUpdate.mock.calls[0][0];
    const range = arg.requestBody.requests[0].deleteDimension.range;
    expect(range.sheetId).toBe(999);
    expect(range.startIndex).toBe(1); // rowNumber(2) - 1
    expect(range.endIndex).toBe(2);
  });
});

describe("validación de enums al escribir (E)", () => {
  it("appendTarea rechaza un estado inválido y no escribe", async () => {
    mockRanges({ "Tareas!A1:AD1": [HEADER_22], "Tareas!A:A": [["h"]] });
    await expect(
      appendTarea(
        {
          rowId: ROW_ID, objetivo: "o", fechaInicio: "2026-07-16", fechaEstimada: "2026-07-20",
          edificio: "E", parteComun: false, dpto: "1A", informe: "i",
          estado: "Trucho" as never, prioridad: "Media",
          imagenes: [], videos: [], documentos: [],
        },
        "sup@x.com"
      )
    ).rejects.toThrow();
    expect(valuesUpdate).not.toHaveBeenCalled();
  });

  it("appendUsuario rechaza un rol inválido y no escribe", async () => {
    await expect(
      appendUsuario({ email: "x@x.com", nombre: "X", rol: "trucho" as never, activo: true })
    ).rejects.toThrow();
    expect(valuesAppend).not.toHaveBeenCalled();
  });
});

describe("getUsuarios (real)", () => {
  it("normaliza rol y trata activo por defecto en true", async () => {
    mockRanges({
      "Usuarios!A:G": [
        ["email", "nombre", "rol", "activo", "creado_en", "actualizado_en"],
        ["Admin@X.com", "Admin", "ADMIN", "", "2026-01-01", ""],
        ["sup@x.com", "Sup", "supervisor", "false", "2026-01-01", ""],
      ],
    });
    const us = await getUsuarios();
    expect(us[0].email).toBe("admin@x.com"); // lowercased
    expect(us[0].rol).toBe("admin");
    expect(us[0].activo).toBe(true); // vacio -> activo
    expect(us[1].activo).toBe(false); // "false" -> inactivo
  });
});

describe("setUsuarioActivo (real)", () => {
  it("encuentra la fila por email y actualiza la columna D", async () => {
    mockRanges({
      "Usuarios!A:G": [
        ["email", "nombre", "rol", "activo", "creado_en", "actualizado_en"],
        ["a@x.com", "A", "admin", "true", "", ""],
        ["b@x.com", "B", "supervisor", "true", "", ""],
      ],
    });
    await setUsuarioActivo("b@x.com", false);
    expect(valuesUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ range: "Usuarios!D3" }) // activo en col D, idx 1 -> fila 3
    );
  });

  it("lanza si el usuario no existe", async () => {
    mockRanges({ "Usuarios!A:G": [["email", "nombre", "rol", "activo", "creado_en", "actualizado_en"]] });
    await expect(setUsuarioActivo("nope@x.com", true)).rejects.toThrow();
  });
});

describe("getConfigValor / setConfigValor", () => {
  const filas = [["max_imagenes", "6"], ["recordatorios_ultimo_envio", "2026-09-19"]];
  it("lee una clave existente y undefined si no está", async () => {
    mockRanges({ "Configuracion!A:B": filas });
    expect(await getConfigValor("recordatorios_ultimo_envio")).toBe("2026-09-19");
    expect(await getConfigValor("no_existe")).toBeUndefined();
  });
  it("escribe en la fila de la clave existente", async () => {
    mockRanges({ "Configuracion!A:B": filas });
    await setConfigValor("recordatorios_ultimo_envio", "2026-09-20");
    expect(valuesUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ range: "Configuracion!A2:B2", requestBody: { values: [["recordatorios_ultimo_envio", "2026-09-20"]] } })
    );
  });
  it("una clave nueva va al final", async () => {
    mockRanges({ "Configuracion!A:B": filas });
    await setConfigValor("otra", "1");
    expect(valuesUpdate).toHaveBeenCalledWith(expect.objectContaining({ range: "Configuracion!A3:B3" }));
  });
});

describe("getConfiguracion (real)", () => {
  // El cache de config vive a nivel de módulo (TTL 5 min): sin limpiarlo, cada test
  // leería lo que dejó el anterior en vez de las filas que mockea.
  beforeEach(() => resetConfigCache());

  it("parsea los valores y cae al default si falta una clave", async () => {
    mockRanges({
      "Configuracion!A2:B": [
        ["max_imagenes", "7"],
        ["max_size_video_mb", "50"],
      ],
    });
    const cfg = await getConfiguracion();
    expect(cfg.maxImagenes).toBe(7);
    expect(cfg.maxSizeVideoMB).toBe(50);
    // max_videos no vino -> default
    expect(cfg.maxVideos).toBeGreaterThan(0);
  });

  it("lee las claves del membrete", async () => {
    mockRanges({
      "Configuracion!A2:B": [
        ["max_imagenes", "7"],
        ["membrete_nombre", "Administración Morinigo"],
        ["membrete_email", "contacto@morinigoadm.com"],
        ["membrete_direccion", "Colombres 528 C.A.B.A"],
        ["membrete_telefono", "Tel: 4957-1938 de 13 a 17hs"],
        ["membrete_logo_url", "https://drive.google.com/logo.png"],
      ],
    });
    const cfg = await getConfiguracion();
    expect(cfg.membreteNombre).toBe("Administración Morinigo");
    expect(cfg.membreteEmail).toBe("contacto@morinigoadm.com");
    expect(cfg.membreteDireccion).toBe("Colombres 528 C.A.B.A");
    expect(cfg.membreteTelefono).toBe("Tel: 4957-1938 de 13 a 17hs");
    expect(cfg.membreteLogoUrl).toBe("https://drive.google.com/logo.png");
  });

  it("deja el membrete vacío si la hoja no tiene esas filas", async () => {
    mockRanges({ "Configuracion!A2:B": [["max_imagenes", "7"]] });
    const cfg = await getConfiguracion();
    expect(cfg.membreteNombre).toBe("");
    expect(cfg.membreteLogoUrl).toBe("");
  });
});

describe("updateConfiguracion (real)", () => {
  it("escribe también las claves del membrete, en un rango que las cubre", async () => {
    mockRanges({});
    await updateConfiguracion({
      maxImagenes: 6,
      maxVideos: 2,
      maxDocumentos: 5,
      maxSizeImagenMB: 10,
      maxSizeVideoMB: 50,
      maxSizePdfMB: 20,
      membreteNombre: "Administración Morinigo",
      membreteEmail: "contacto@morinigoadm.com",
      membreteDireccion: "Colombres 528 C.A.B.A",
      membreteTelefono: "Tel: 4957-1938 de 13 a 17hs",
      membreteLogoUrl: "https://drive.google.com/logo.png",
    });
    const call = valuesUpdate.mock.calls.at(-1)![0];
    expect(call.range).toBe("Configuracion!A2:B12");
    const claves = call.requestBody.values.map((r: [string, unknown]) => r[0]);
    expect(claves).toContain("membrete_nombre");
    expect(claves).toContain("membrete_logo_url");
    expect(call.requestBody.values).toHaveLength(11);
  });
});

describe("getDptos (real)", () => {
  it("filtra por edificio de forma tolerante a acentos/mayusculas", async () => {
    mockRanges({
      "Dptos!A:F": [
        ["id_dpto", "uf", "dpto", "edificio_ref"],
        ["1", "12", "1A", "Belgrano 1429"],
        ["2", "13", "2B", "OTRO EDIFICIO"],
      ],
    });
    const dptos = await getDptos("BELGRANO 1429");
    expect(dptos).toHaveLength(1);
    expect(dptos[0].dpto).toBe("1A");
  });

  // La UF se agrego como columna B, asi que edificio_ref quedo en la D: el rango que se
  // lee tiene que pasar de A:C a A:F o los dptos se quedan sin edificio y no filtran.
  it("lee la uf y sigue leyendo edificio_ref aunque se corra de columna", async () => {
    mockRanges({
      "Dptos!A:F": [
        ["id_dpto", "uf", "dpto", "edificio_ref", "edificio_cuit"],
        ["1", "12", "1A", "Belgrano 1429", "30-123"],
      ],
    });
    const [d] = await getDptos();
    expect(d.uf).toBe("12");
    expect(d.edificioRef).toBe("Belgrano 1429");
  });

  it("tolera la uf vacia", async () => {
    mockRanges({
      "Dptos!A:F": [
        ["id_dpto", "uf", "dpto", "edificio_ref"],
        ["1", "", "1A", "Belgrano 1429"],
      ],
    });
    const [d] = await getDptos();
    expect(d.uf).toBe("");
  });

  // Entre el deploy y el alta de la columna en la planilla, la hoja sigue teniendo los
  // headers viejos: la app tiene que seguir andando, con la uf vacia.
  it("funciona con la hoja vieja, sin columna uf", async () => {
    mockRanges({
      "Dptos!A:F": [
        ["id_dpto", "dpto", "edificio_ref"],
        ["1", "1A", "Belgrano 1429"],
      ],
    });
    const [d] = await getDptos();
    expect(d.uf).toBe("");
    expect(d.dpto).toBe("1A");
    expect(d.edificioRef).toBe("Belgrano 1429");
  });

  it("acepta el header escrito como unidad funcional", async () => {
    mockRanges({
      "Dptos!A:F": [
        ["id_dpto", "Unidad Funcional", "dpto", "edificio_ref"],
        ["1", "7", "1A", "Belgrano 1429"],
      ],
    });
    const [d] = await getDptos();
    expect(d.uf).toBe("7");
  });
});

describe("getEdificios (real)", () => {
  it("lee la columna A y descarta vacios", async () => {
    mockRanges({ "Edificios!A2:A": [["Edif A"], [""], ["Edif B"]] });
    const es = await getEdificios();
    expect(es.map((e) => e.nombre)).toEqual(["Edif A", "Edif B"]);
  });
});
