import { Platform } from "react-native";
import Constants from "expo-constants";
import i18n from "../i18n";
import { ask as askUser } from "../components/sheets/base/overlayStore";
import { useAppStore } from "../store/useAppStore";
import { isStoreCode } from "./barcode";

// The name of a product from its barcode, asked to Open Food Facts: free, no
// account, food and toiletries mostly. The only thing the app ever asks the
// internet, and only once the user has turned it on in Settings. Nothing is
// sent but the barcode and the app's name.

const TIMEOUT_MS = 5000;
const MAX_NAME = 80;

// Asked once per launch for each code. What failed is asked again.
const known = new Map<string, Promise<string>>();

// "Coquillettes" by "Barilla, …" reads "Coquillettes Barilla".
function nameOf(product: Record<string, unknown>, language: string): string {
  const text = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
  const name = text(product[`product_name_${language}`]) || text(product.product_name);
  const brand = text(text(product.brands).split(",")[0]);
  const full =
    name && brand && !name.toLowerCase().includes(brand.toLowerCase()) ? `${name} ${brand}` : name || brand;
  return full.slice(0, MAX_NAME).trim();
}

async function ask(code: string): Promise<string> {
  const language = i18n.language;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    // "all": its sister sites too, for what isn't food.
    const response = await fetch(
      `https://world.openfoodfacts.org/api/v2/product/${code}.json?product_type=all&fields=product_name,product_name_${language},brands`,
      {
        signal: controller.signal,
        // A browser doesn't let a page name itself.
        headers:
          Platform.OS === "web"
            ? undefined
            : { "User-Agent": `MyInventory/${Constants.expoConfig?.version ?? "0"}` },
      }
    );
    // Unknown there: an answer like any other.
    if (response.status === 404) return "";
    if (!response.ok) throw new Error(`Status ${response.status}`);
    const answer = (await response.json()) as { product?: Record<string, unknown> };
    return answer.product ? nameOf(answer.product, language) : "";
  } finally {
    clearTimeout(timer);
  }
}

export type ProductLookup = {
  // Empty when there is none.
  name: string;
  // Why there is none: unknown there, or no answer (no network, too slow).
  // Null when the user hasn't turned this on: nothing was asked.
  missing: "not_found" | "no_answer" | null;
  // The name may be another shop's product under the same code: only to be
  // suggested, never filled in without the user's agreement.
  uncertain: boolean;
};

// Nothing was asked.
export const NO_LOOKUP: ProductLookup = { name: "", missing: null, uncertain: false };

// The first time the app doesn't know a product: asks whether the internet may
// be asked. Closed without an answer, the question comes back next time.
export async function offerProductLookup(): Promise<void> {
  const { productLookup, setProductLookup } = useAppStore.getState();
  if (productLookup !== null) return;
  const answer = await askUser<"yes" | "no" | "later">({
    title: i18n.t("scan.offer_title"),
    message: i18n.t("scan.offer_text"),
    buttons: [
      { key: "yes", label: i18n.t("scan.offer_yes"), tone: "primary" },
      { key: "no", label: i18n.t("scan.offer_no"), tone: "plain" },
    ],
    cancelKey: "later",
  });
  if (answer === "later") return;
  // It already holds for now, even if it can't be remembered.
  await setProductLookup(answer === "yes").catch((e) =>
    console.warn("Remembering the choice failed", e)
  );
}

// Never fails.
export async function lookupProductName(code: string): Promise<ProductLookup> {
  if (!useAppStore.getState().productLookup) return NO_LOOKUP;
  let asked = known.get(code);
  if (!asked) {
    asked = ask(code);
    known.set(code, asked);
  }
  try {
    const name = await asked;
    return { name, missing: name ? null : "not_found", uncertain: !!name && isStoreCode(code) };
  } catch (e) {
    known.delete(code);
    console.warn("Looking the product up failed", e);
    return { name: "", missing: "no_answer", uncertain: false };
  }
}
