import { describe, it, expect } from "vitest";
import { rowsToConsorcios } from "./consorcios";

// Encabezados reales de _Consorcios (archivo ALTA): A:C los mantiene ia-drive-doc-processor,
// la D (ACTIVO) es propia de esta app.
const HEADER = ["NOMBRE CANÓNICO", "CUIT", "NOMBRES ALTERNATIVOS", "ACTIVO"];

describe("rowsToConsorcios", () => {
  it("mapea nombre, cuit y nombres alternativos (separados por |)", () => {
    const cs = rowsToConsorcios([
      HEADER,
      ["BELGRANO 1429", "30-54410451-5", "Av. Belgrano 1429 | BELGRANO 1431", "TRUE"],
    ]);
    expect(cs).toEqual([
      {
        nombre: "BELGRANO 1429",
        cuit: "30-54410451-5",
        nombresAlternativos: ["Av. Belgrano 1429", "BELGRANO 1431"],
      },
    ]);
  });

  it("filtra inactivos por la columna ACTIVO, esté donde esté", () => {
    const cs = rowsToConsorcios([
      HEADER,
      ["ALTA", "30-1", "", "TRUE"],
      ["BAJA", "30-2", "", "FALSE"],
      ["BAJA MINUSCULA", "30-3", "", " false "],
    ]);
    expect(cs.map((c) => c.nombre)).toEqual(["ALTA"]);
  });

  it("el valor de ACTIVO no se cuela como nombre alternativo", () => {
    const [c] = rowsToConsorcios([HEADER, ["ACEVEDO 450", "30-71904840-0", "", "TRUE"]]);
    expect(c!.nombresAlternativos).toEqual([]);
  });

  it("ACTIVO vacío o faltante cuenta como activo (altas nuevas desde el otro sistema)", () => {
    const cs = rowsToConsorcios([HEADER, ["TALCAHUANO 16", "30-53184986-4"], ["X", "30-4", "", ""]]);
    expect(cs.map((c) => c.nombre)).toEqual(["TALCAHUANO 16", "X"]);
  });

  it("sin columna ACTIVO en el encabezado, todos activos", () => {
    const cs = rowsToConsorcios([
      ["NOMBRE CANÓNICO", "CUIT", "NOMBRES ALTERNATIVOS"],
      ["A", "30-1", "FALSE"],
    ]);
    expect(cs).toHaveLength(1);
    expect(cs[0]!.nombresAlternativos).toEqual(["FALSE"]);
  });

  it("si hay columna ALIAS, también suma nombres alternativos", () => {
    const [c] = rowsToConsorcios([
      ["NOMBRE CANÓNICO", "CUIT", "NOMBRES ALTERNATIVOS", "ALIAS", "ACTIVO"],
      ["GARAY 350", "30-11111111-1", "Garay 350", "aliasX", "TRUE"],
    ]);
    expect(c!.nombresAlternativos).toEqual(["Garay 350", "aliasX"]);
  });

  it("descarta filas sin nombre y el encabezado mismo", () => {
    const cs = rowsToConsorcios([HEADER, ["", "30-3", "", "TRUE"], ["A", "30-1", "", "TRUE"]]);
    expect(cs.map((c) => c.nombre)).toEqual(["A"]);
  });

  it("cuit vacío -> null", () => {
    expect(rowsToConsorcios([HEADER, ["X", "", "", "TRUE"]])[0]!.cuit).toBeNull();
  });

  it("hoja vacía -> []", () => {
    expect(rowsToConsorcios([])).toEqual([]);
  });

  it("sin encabezado de nombre falla fuerte en vez de devolver cero consorcios", () => {
    expect(() => rowsToConsorcios([["BELGRANO 1429", "30-1", "", "TRUE"]])).toThrow(
      /NOMBRE CANÓNICO/
    );
  });
});
