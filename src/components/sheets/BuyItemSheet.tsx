import React, { useRef } from "react";
import { useTranslation } from "react-i18next";
import { ShoppingItem } from "../../db/repository";
import { useDraft } from "../../hooks/useDraft";
import { Stepper } from "../Stepper";
import { AppSheet, AppSheetHandle } from "./base/AppSheet";
import { Card, Headline, Muted, SwitchRow } from "./base/SheetUI";
import { useSheetAction } from "./base/useSheetAction";

type Props = {
  // Null when the sheet is closed.
  item: ShoppingItem | null;
  // The item is listed because it isn't checked: the user has none, whatever
  // its quantity says, so what is bought replaces it.
  unchecked: boolean;
  onClose: () => void;
  onConfirm: (
    item: ShoppingItem,
    bought: number,
    keepOld: boolean
  ) => Promise<void | (() => void)>;
};

export function BuyItemSheet({ item, unchecked, onClose, onConfirm }: Props) {
  const { t } = useTranslation();
  const sheet = useRef<AppSheetHandle>(null);
  const run = useSheetAction(sheet);
  const { draft, patch, dirty } = useDraft(!!item, () => ({ bought: 1, oldEmpty: false }));
  const { bought, oldEmpty } = draft;

  const asksAboutOld = !unchecked && !!item && item.quantity > 0;
  const left = asksAboutOld && !oldEmpty ? item.quantity : 0;
  const confirm = () => item && run(() => onConfirm(item, bought, left > 0));

  return (
    <AppSheet
      ref={sheet}
      open={!!item}
      onClose={onClose}
      title={item?.name ?? ""}
      primary={{ label: t("kit.fulfill_confirm"), onPress: confirm }}
      guard={{ dirty, canSave: true, onSave: confirm }}
    >
      <Headline>{t("shop.bought_title")}</Headline>
      <Stepper
        size="large"
        min={1}
        value={bought}
        onChange={(value) => patch({ bought: value })}
        accessibilityLabel={t("shop.bought_title")}
      />
      {asksAboutOld && (
        <Card>
          <SwitchRow
            label={t("shop.old_empty")}
            value={oldEmpty}
            onChange={(value) => patch({ oldEmpty: value })}
          />
        </Card>
      )}
      <Muted style={{ textAlign: "center" }}>
        {left > 0
          ? t("shop.result_add", { left, total: left + bought })
          : t("shop.result", { total: bought })}
      </Muted>
    </AppSheet>
  );
}
