import { AlcoholNumberField } from "./alcohol-number-field.js";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { FileUp, Plus, X } from "lucide-react";
import { hubApi, type AlcoholStorageRow, type Bootstrap, type CsvImportResult } from "../../hub-api.js";
import { messageOf, rupeesToPaise, type NoticeSetter } from "../../lib/format.js";
import { CsvImportBox } from "../ui/csv-import-box.js";

const PLAIN_LIQUOR_IMPORT_TEMPLATE = [
  "name,bar_counter,large_bottle_ml,small_bottle_ml,sealed_large_count,open_large_ml,sealed_small_count,shot_price,small_bottle_price,large_bottle_price,active",
  "Imported Whisky,Bar,750,180,6,120,3,40,250,900,true",
].join("\n");

const PREPARED_ALCOHOL_IMPORT_TEMPLATE = [
  "name,bar_counter,price,recipe,active",
  "Whisky Sour,Bar,350,Imported Whisky:60,true",
].join("\n");

const sharedStockHint = "A liquor the bar already stocks under the same name uses the same bottles, so its opening stock here is ignored.";

function AlcoholItemCreatePanel({
  bootstrap,
  plainLiquors,
  eventId,
  invalidate,
  setNotice
}: {
  bootstrap: Bootstrap;
  plainLiquors: AlcoholStorageRow[];
  eventId: string | null;
  invalidate: () => Promise<void>;
  setNotice: NoticeSetter;
}) {
  const [type, setType] = useState<"plain_liquor" | "prepared_product">("plain_liquor");
  const [name, setName] = useState("");
  const [unitId, setUnitId] = useState(
    bootstrap.productionUnits.find((unit) => unit.name.toLowerCase().includes("bar"))?.id ?? "",
  );
  const [largeMl, setLargeMl] = useState("750");
  const [smallMl, setSmallMl] = useState("180");
  const [sealedLarge, setSealedLarge] = useState("0");
  const [openMl, setOpenMl] = useState("0");
  const [sealedSmall, setSealedSmall] = useState("0");
  const [shotPrice, setShotPrice] = useState("");
  const [smallPrice, setSmallPrice] = useState("");
  const [largePrice, setLargePrice] = useState("");
  const [productPrice, setProductPrice] = useState("");
  const [recipe, setRecipe] = useState<Array<{ liquorMenuItemId: string; mlPerUnit: string }>>([]);
  const [plainImportResult, setPlainImportResult] = useState<CsvImportResult | null>(null);
  const [productImportResult, setProductImportResult] = useState<CsvImportResult | null>(null);

  const create = useMutation({
    mutationFn: () => {
      const largeBottleMl = Number(largeMl || 750);
      const smallBottleMl = Number(smallMl || 180);
      const variants =
        type === "plain_liquor"
          ? [
              {
                label: "30 ml",
                kind: "shot",
                pricePaise: rupeesToPaise(shotPrice),
                volumeMl: 30,
                inventoryAction: "large_ml",
                sortOrder: 0,
                active: rupeesToPaise(shotPrice) > 0,
              },
              {
                label: `${smallBottleMl} ml`,
                kind: "small_bottle",
                pricePaise: rupeesToPaise(smallPrice),
                volumeMl: smallBottleMl,
                inventoryAction: "small_bottle",
                sortOrder: 1,
                active: rupeesToPaise(smallPrice) > 0,
              },
              {
                label: `${largeBottleMl} ml`,
                kind: "large_bottle",
                pricePaise: rupeesToPaise(largePrice),
                volumeMl: largeBottleMl,
                inventoryAction: "large_bottle",
                sortOrder: 2,
                active: rupeesToPaise(largePrice) > 0,
              },
            ].filter((variant) => variant.active)
          : [
              {
                label: "Regular",
                kind: "default",
                pricePaise: rupeesToPaise(productPrice),
                volumeMl: null,
                inventoryAction: "none",
                sortOrder: 0,
                active: true,
              },
            ];
      return hubApi.createAlcoholItem({
        eventId,
        type,
        name,
        productionUnitId: unitId || null,
        largeBottleMl,
        smallBottleMl,
        sealedLargeCount: Number(sealedLarge || 0),
        openLargeMl: Number(openMl || 0),
        sealedSmallCount: Number(sealedSmall || 0),
        variants,
        recipeIngredients:
          type === "prepared_product"
            ? recipe
                .filter((row) => row.liquorMenuItemId && Number(row.mlPerUnit) > 0)
                .map((row) => ({
                  liquorMenuItemId: row.liquorMenuItemId,
                  mlPerUnit: Number(row.mlPerUnit),
                }))
            : [],
      });
    },
    onSuccess: async () => {
      setName("");
      setShotPrice("");
      setSmallPrice("");
      setLargePrice("");
      setProductPrice("");
      setRecipe([]);
      await invalidate();
      setNotice({ tone: "good", text: "Alcohol item added." });
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
  });
  const importPlainLiquor = useMutation({
    mutationFn: (csv: string) => hubApi.importAlcoholCsv("plain_liquor", csv, eventId),
    onSuccess: async (result) => {
      setPlainImportResult(result);
      await invalidate();
      setNotice({
        tone: result.failed ? "bad" : "good",
        text: `${result.created} liquor items added, ${result.updated} updated.${result.failed ? ` ${result.failed} rows need fixing.` : ""}`,
      });
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
  });
  const importPreparedProducts = useMutation({
    mutationFn: (csv: string) => hubApi.importAlcoholCsv("prepared_product", csv, eventId),
    onSuccess: async (result) => {
      setProductImportResult(result);
      await invalidate();
      setNotice({
        tone: result.failed ? "bad" : "good",
        text: `${result.created} alcohol products added, ${result.updated} updated.${result.failed ? ` ${result.failed} rows need fixing.` : ""}`,
      });
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
  });

  const canSubmit =
    name.trim() &&
    (type === "plain_liquor"
      ? [shotPrice, smallPrice, largePrice].some((value) => rupeesToPaise(value) > 0)
      : rupeesToPaise(productPrice) > 0);

  return (
    <div className="catalog-create-actions alcohol-create-actions">
      <details className="create-disclosure alcohol-form-panel alcohol-create-details">
        <summary><Plus size={16} aria-hidden="true" /> Add alcohol item</summary>
        <form
          className="alcohol-form"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate();
          }}
        >
          <label>
            Type
            <select value={type} onChange={(event) => setType(event.target.value as "plain_liquor" | "prepared_product")}>
              <option value="plain_liquor">Plain liquor</option>
              <option value="prepared_product">Prepared alcohol product</option>
            </select>
          </label>
          <label>
            Name
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder={type === "plain_liquor" ? "Royal Stag" : "Whisky Sour"} />
          </label>
          <label>
            Bar counter
            <select value={unitId} onChange={(event) => setUnitId(event.target.value)}>
              <option value="">Alcohol group default</option>
              {bootstrap.productionUnits
                .filter((unit) => unit.active)
                .map((unit) => (
                  <option key={unit.id} value={unit.id}>
                    {unit.name}
                  </option>
                ))}
            </select>
          </label>
          {type === "plain_liquor" ? (
            <div className="alcohol-form-groups">
              <fieldset>
                <legend>Bottle sizes</legend>
                <AlcoholNumberField label="Large" unit="ml" value={largeMl} onChange={(event) => setLargeMl(event.target.value)} inputMode="numeric" aria-label="Large ml" />
                <AlcoholNumberField label="Small" unit="ml" value={smallMl} onChange={(event) => setSmallMl(event.target.value)} inputMode="numeric" aria-label="Small ml" />
              </fieldset>
              <fieldset>
                <legend>Opening stock</legend>
                <label>
                  Large bottles
                  <input value={sealedLarge} onChange={(event) => setSealedLarge(event.target.value)} inputMode="numeric" />
                </label>
                <label>
                  Small bottles
                  <input value={sealedSmall} onChange={(event) => setSealedSmall(event.target.value)} inputMode="numeric" />
                </label>
                <AlcoholNumberField label="Open large" unit="ml" min={-1_000_000} value={openMl} onChange={(event) => setOpenMl(event.target.value)} inputMode="numeric" aria-label="Open large ml" />
              </fieldset>
              <fieldset>
                <legend>Menu prices</legend>
                <AlcoholNumberField label="30 ml peg" unit="₹" value={shotPrice} onChange={(event) => setShotPrice(event.target.value)} inputMode="decimal" placeholder="120" aria-label="30 ml price" />
                <AlcoholNumberField label="Small bottle" unit="₹" value={smallPrice} onChange={(event) => setSmallPrice(event.target.value)} inputMode="decimal" placeholder="480" aria-label="Small bottle price" />
                <AlcoholNumberField label="Large bottle" unit="₹" value={largePrice} onChange={(event) => setLargePrice(event.target.value)} inputMode="decimal" placeholder="1800" aria-label="Large bottle price" />
              </fieldset>
            </div>
          ) : (
            <>
              <label className="alcohol-product-price">
                Price
                <input value={productPrice} onChange={(event) => setProductPrice(event.target.value)} inputMode="decimal" placeholder="350" />
              </label>
              <div className="recipe-list">
                {recipe.map((row, index) => (
                  <div className="recipe-row" key={index}>
                    <select
                      aria-label={`Liquor ${index + 1}`}
                      value={row.liquorMenuItemId}
                      onChange={(event) =>
                        setRecipe((current) =>
                          current.map((entry, entryIndex) =>
                            entryIndex === index ? { ...entry, liquorMenuItemId: event.target.value } : entry,
                          ),
                        )
                      }
                    >
                      <option value="">Choose liquor</option>
                      {plainLiquors.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                    <input
                      aria-label={`Liquor ${index + 1} quantity in ml`}
                      value={row.mlPerUnit}
                      onChange={(event) =>
                        setRecipe((current) =>
                          current.map((entry, entryIndex) =>
                            entryIndex === index ? { ...entry, mlPerUnit: event.target.value } : entry,
                          ),
                        )
                      }
                      inputMode="numeric"
                      placeholder="ml"
                    />
                    <button type="button" className="secondary-inline" aria-label={`Remove liquor ${index + 1}`} onClick={() => setRecipe((current) => current.filter((_, entryIndex) => entryIndex !== index))}>
                      <X size={14} />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="secondary-inline"
                  onClick={() => setRecipe((current) => [...current, { liquorMenuItemId: plainLiquors[0]?.id ?? "", mlPerUnit: "30" }])}
                >
                  <Plus size={14} />
                  Add liquor
                </button>
              </div>
            </>
          )}
          {eventId && type === "plain_liquor" ? <p className="soft-note">{sharedStockHint}</p> : null}
          {!canSubmit ? <p className="soft-note">Enter a name and at least one menu price to add an item.</p> : null}
          <button type="submit" disabled={!canSubmit || create.isPending}>
            {create.isPending ? "Adding…" : "Add alcohol item"}
          </button>
        </form>
      </details>
      <details className="create-disclosure csv-import-details alcohol-import-details">
        <summary><FileUp size={16} aria-hidden="true" /> Import alcohol from CSV</summary>
        {eventId ? <p className="soft-note">{sharedStockHint}</p> : null}
        <div className="csv-import-grid">
          <CsvImportBox
            title="Plain liquor stock"
            templateName="plain-liquor-template.csv"
            templateCsv={PLAIN_LIQUOR_IMPORT_TEMPLATE}
            busy={importPlainLiquor.isPending}
            result={plainImportResult}
            onImport={(csv) => importPlainLiquor.mutate(csv)}
          />
          <CsvImportBox
            title="Prepared alcohol products"
            templateName="prepared-alcohol-template.csv"
            templateCsv={PREPARED_ALCOHOL_IMPORT_TEMPLATE}
            busy={importPreparedProducts.isPending}
            result={productImportResult}
            onImport={(csv) => importPreparedProducts.mutate(csv)}
          />
        </div>
      </details>
    </div>
  );
}

export { AlcoholItemCreatePanel };
