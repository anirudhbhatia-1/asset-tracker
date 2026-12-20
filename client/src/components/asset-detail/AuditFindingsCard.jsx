import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardCheck } from 'lucide-react';
import Card, { CardHeader, CardBody } from '../ui/Card';
import Pill from '../ui/Pill';
import { assetAuditsApi } from '../../api/assetAuditsApi';
import { ITEM_RESULTS } from '../../utils/assetAudits';
import { formatDateTime } from '../../utils/formatters';

/** Every time an audit checked this asset, and what it found. */
export default function AuditFindingsCard({ assetId, revision }) {
  const [loaded, setLoaded] = useState({});
  useEffect(() => {
    const controller = new AbortController();
    assetAuditsApi.assetFindings(assetId, controller.signal)
      .then((findings) => { if (!controller.signal.aborted) setLoaded({ assetId, findings }); })
      .catch(() => { if (!controller.signal.aborted) setLoaded({ assetId, failed: true }); });
    return () => controller.abort();
  }, [assetId, revision]);
  const { findings, failed } = loaded.assetId === assetId ? loaded : {};

  return (
    <Card>
      <CardHeader icon={ClipboardCheck} title="Audit History" />
      <CardBody>
        {failed ? <p className="text-sm text-secondary">Could not load the audit history. Use Refresh to retry.</p>
          : !findings ? <p role="status" className="text-sm text-secondary">Loading…</p>
            : !findings.length ? <p className="text-sm text-secondary">No audit has checked this asset yet.</p> : (
              <ol className="divide-y divide-border/60">
                {findings.map((finding) => (
                  <li key={finding.id} className="py-3 first:pt-0 last:pb-0 text-sm wrap-anywhere">
                    <div className="flex flex-wrap items-center gap-2">
                      <Pill tone={ITEM_RESULTS[finding.result]?.tone}>{ITEM_RESULTS[finding.result]?.label || finding.result}</Pill>
                      <span className="text-primary">with {finding.employeeName}</span>
                      <Link to={`/audits?audit=${finding.auditId}`} className="ml-auto text-xs text-accent hover:underline">Open audit</Link>
                    </div>
                    <p className="text-xs text-secondary mt-1">{formatDateTime(finding.checkedAt)}{finding.checkedByName && ` by ${finding.checkedByName}`}</p>
                    {finding.remarks && <p className="text-xs text-primary/80 mt-1">“{finding.remarks}”</p>}
                  </li>
                ))}
              </ol>
            )}
      </CardBody>
    </Card>
  );
}
