import React, { useState } from 'react';
import DraftModal from '../ui/DraftModal';
import Button from '../ui/Button';
import { ticketRef } from '../../utils/ticketMeta';

// Asks why a resolved ticket is being reopened. The reason is optional on
// the API, so Reopen stays enabled with an empty note.
function ReopenForm({ ticket, onClose, onReopen }) {
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleClose = () => {
    if (!submitting) onClose();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await onReopen(ticket.id, note.trim());
      onClose();
    } catch {
      // The tickets hook already shows a toast; keep the modal open to retry.
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <DraftModal busy={submitting} dirty={note.trim()}
      isOpen={!!ticket}
      onClose={handleClose}
      title={`Reopen ${ticketRef(ticket)}`}
      maxWidth="max-w-md"
      footer={requestClose => (
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={requestClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="reopen-ticket" loading={submitting}>
            Reopen
          </Button>
        </div>
      )}
    >
      <form id="reopen-ticket" onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="reopen-note" className="block text-xs font-semibold text-secondary uppercase tracking-wider mb-2">
            Reason for reopening (optional)
          </label>
          <textarea
            id="reopen-note"
            rows={4}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="E.g., The issue came back after a restart."
            maxLength={1000}
            disabled={submitting}
            className="w-full px-3 py-2 bg-base border border-border rounded-lg text-sm text-primary placeholder:text-secondary focus:outline-none focus:ring-2 focus:ring-accent resize-none"
          />
        </div>
      </form>
    </DraftModal>
  );
}

export default function ReopenTicketModal(props) {
  return props.ticket ? <ReopenForm key={props.ticket.id} {...props} /> : null;
}
