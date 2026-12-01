import { httpsCallable } from "firebase/functions";
import { functions } from "../firebase-config.js";

export async function downloadClientPriceList() {
  const call = httpsCallable(functions, "downloadClientPriceList", { timeout: 120000 });
  const result = await call({});
  const data = result?.data || {};
  if (!data.base64) {
    throw new Error("Порожній файл прайсу.");
  }

  const binary = atob(data.base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  const blob = new Blob([bytes], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = data.fileName || "prajs.xlsx";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return data;
}
