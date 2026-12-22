import React from "react";
import { useTranslation } from "react-i18next";
import { ScanCamera } from "../scan/ScanCamera";

// The camera, reading the code on the other phone.
export function QrScanner({ onRead }: { onRead: (text: string) => void }) {
  const { t } = useTranslation();
  return (
    <ScanCamera
      types={["qr"]}
      label={t("loan.scan_it")}
      askText={t("loan.camera_ask")}
      deniedText={t("loan.camera_denied")}
      onRead={onRead}
    />
  );
}
