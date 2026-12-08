"use client";

import { PageHead, Table } from "@/components/admin/AdminShell";
import { PAYMENT_PURPOSE, PAYMENT_STATUS } from "@/components/admin/labels";
import { ErrorNote, Loading } from "@/components/Screen";
import { api } from "@/lib/api";
import { ckb, dayTime, naira, seconds } from "@/lib/format";
import { usePaged } from "@/lib/useLoad";
import { PAYMENT_TONE } from "@/lib/util";


export default function AdminPayments() {
  const payments = usePaged((beforeId) => api.adminPayments(beforeId), []);

  return (
    <>
      <PageHead title="Payments" note="Every payment goes over Fiber. Naira amounts use the rate on the day each payment was made." />
      <ErrorNote message={payments.error} />
      {!payments.data && !payments.error && <Loading />}

      {payments.data && (
        <Table head={["Payment", "Purpose", "Direction", "Amount", "Status", "Took", "Field"]}>
          {payments.data.items.map((p) => (
            <tr key={p.id}>
              <td>#{p.id}<div className="text-xs text-muted">{dayTime(p.created_at)}</div></td>
              <td>{PAYMENT_PURPOSE[p.purpose]}</td>
              <td>{p.direction === "in" ? "To Gonaki" : "From Gonaki"}</td>
              <td className="font-semibold">{naira(p.amount_ngn)}<div className="text-xs font-normal text-muted">{ckb(p.amount_ckb)}</div></td>
              <td className={`font-semibold ${PAYMENT_TONE[p.status] ?? ""}`}>{PAYMENT_STATUS[p.status]}</td>
              <td>{seconds(p.settle_ms) || "–"}</td>
              <td>{p.field_id ? `#${p.field_id}` : "–"}</td>
            </tr>
          ))}
        </Table>
      )}
      {payments.data?.next_before_id && <button className="btn-ghost max-w-xs" onClick={payments.more}>Show more</button>}
    </>
  );
}
