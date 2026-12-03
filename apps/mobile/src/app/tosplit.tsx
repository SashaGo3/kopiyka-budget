import { TransactionList, useTransactions } from "@/components/TransactionList";
import { Empty } from "@/components/ui";
import { t } from "@/i18n";

export default function ToSplit() {
  const rows = useTransactions("t.to_split=1 AND t.transfer_id IS NULL", [], 500);
  return <TransactionList rows={rows} empty={<Empty title={t("people.toSplit.empty")} hint={t("people.toSplit.emptyHint")} />} />;
}
