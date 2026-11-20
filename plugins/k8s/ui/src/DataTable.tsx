// Rows from a query returning TableData.
import { Panel, text, useDataSource, useLocale } from "@shelter/sdk";
import { formatValue } from "./format";
import { useT } from "./i18n";
import css from "./k8s.module.css";

export interface DataTableProps {
  title: string;
  connection: string | undefined;
  query: string | undefined; // a query of the page returning TableData
  args?: Record<string, unknown>;
  refresh?: number; // seconds
  empty?: string; // shown when there are no rows
}

export function DataTable({ title, connection, query, args, refresh = 30, empty }: DataTableProps) {
  const locale = useLocale();
  const t = useT();
  const { data, error, loading } = useDataSource({ connection, query, args, refresh, kind: "table" });
  const aside = error ? t("data.error") : loading ? t("data.loading") : null;
  const align = (a: "start" | "end") => (a === "end" ? css.alignEnd : undefined);
  return (
    <Panel title={title} aside={aside}>
      {data && data.rows.length > 0 ? (
        <table className={css.dataTable}>
          <thead>
            <tr>
              {data.columns.map((c) => (
                <th key={c.key} className={align(c.align)}>
                  {text(c.label, locale)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row, i) => (
              <tr key={i}>
                {data.columns.map((c) => {
                  const v = row[c.key];
                  return (
                    <td key={c.key} className={align(c.align)}>
                      {typeof v === "number" ? formatValue(v, null, locale) : (v ?? "")}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        !loading && <p className="muted">{error ?? (data ? empty || t("data.empty") : "")}</p>
      )}
    </Panel>
  );
}
