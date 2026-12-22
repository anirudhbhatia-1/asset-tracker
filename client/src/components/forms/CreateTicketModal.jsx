import React, { useState, useEffect, useRef } from 'react';
import SegmentedControl from '../ui/SegmentedControl';
import { useAuth } from '../../context/AuthContext';
import { getEmployeeAssets } from '../../api/employeesApi';
import { getCategories } from '../../api/categoriesApi';
import DraftModal from '../ui/DraftModal';
import Button from '../ui/Button';
import Field, { Input, Select, Textarea } from '../ui/Field';
import { DEFAULT_PRIORITY, PRIORITIES, QUEUE_HINTS, defaultQueueFor, queueLabel, resolveRequestedItem } from '../../utils/ticketMeta';

const TYPES = [
  { value: 'issue', label: 'Report a problem' },
  { value: 'request', label: 'Make a request' },
];

const PRIORITY_HINT = {
  low: 'This can wait.',
  medium: 'You can keep working for now.',
  high: 'Work is disrupted. Escalates after 10 minutes without a response.',
  urgent: 'Work is blocked. Escalates after 10 minutes without a response.',
};

const TicketForm = ({ isOpen, onClose, onSubmit, onCreated, initialType = 'issue', initialAssetId = '' }) => {
  const { user } = useAuth();
  const [type, setType] = useState(initialType);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assetId, setAssetId] = useState(initialAssetId);
  // "What do you need?": a category name or anything typed.
  const [requestText, setRequestText] = useState('');
  const [priority, setPriority] = useState(DEFAULT_PRIORITY);
  // Follows the ticket type until the person picks a department themselves.
  const [targetAdminType, setTargetAdminType] = useState(defaultQueueFor(initialType));
  const [departmentChosen, setDepartmentChosen] = useState(false);

  const [myAssets, setMyAssets] = useState([]);
  const [categories, setCategories] = useState([]);
  const [context, setContext] = useState('loading');
  const [retry, setRetry] = useState(0);
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [titleError, setTitleError] = useState(null);
  const titleInputRef = useRef(null);
  // Only the id is used below; depending on the whole user object would reset
  // the form whenever the session refreshes it while the dialog is open.
  const userId = user?.id;
  // HR raising a ticket would not target themselves.
  const queues = ['it', 'hardware', ...(user?.role !== 'hr' ? ['hr'] : [])];

  // The optional lookup never blocks writing or sending a ticket.
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const issue = type === 'issue';
    const load = issue ? (userId ? getEmployeeAssets(userId) : Promise.resolve({ data: [] })) : getCategories();
    load.then(res => {
      if (!active) return;
      const rows = res.data?.data ?? res.data;
      if (!Array.isArray(rows)) throw new Error('Invalid options');
      if (issue) {
        setMyAssets(rows);
        setAssetId(previous => rows.some(item => String(item.id) === String(previous)) ? previous : '');
      } else setCategories(rows);
      setContext('ready');
    }).catch(() => {
      if (!active) return;
      setContext('failed');
    });
    return () => { active = false; };
  }, [isOpen, userId, type, retry]);

  useEffect(() => {
    if (isOpen && !window.matchMedia?.('(pointer: coarse)').matches) titleInputRef.current?.focus();
  }, [isOpen]);

  const chooseType = (value) => {
    if (value === type) return;
    setContext('loading');
    setType(value);
    if (!departmentChosen) setTargetAdminType(defaultQueueFor(value));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitError('');
    if (!title.trim()) {
      setTitleError('Enter a short title for the ticket.');
      titleInputRef.current?.focus();
      return;
    }
    setSubmitting(true);

    const requested = type === 'request' ? resolveRequestedItem(requestText, context === 'ready' ? categories : []) : {};
    const payload = {
      type,
      title: title.trim(),
      description: description.trim() || undefined,
      assetId: type === 'issue' && assetId ? parseInt(assetId, 10) : undefined,
      categoryId: requested.categoryId,
      requestedItem: requested.requestedItem,
      priority,
      targetAdminType,
    };

    try {
      const created = await onSubmit(payload);
      if (onCreated) onCreated(created);
      else onClose();
    } catch (err) {
      setSubmitError(err.response?.data?.message || 'Could not submit the ticket. Your draft is still here.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <DraftModal
      busy={submitting}
      dirty={title || description || requestText || type !== initialType || String(assetId ?? '') !== String(initialAssetId ?? '') ||
        priority !== DEFAULT_PRIORITY || targetAdminType !== defaultQueueFor(initialType)}
      isOpen={isOpen}
      onClose={onClose}
      title="Raise a ticket"
      maxWidth="max-w-xl"
      footer={requestClose => (
        <>
          {submitError && <p role="alert" className="w-full text-sm text-error wrap-anywhere">{submitError}</p>}
          <Button disabled={submitting} variant="ghost" onClick={requestClose}>Cancel</Button>
          <Button type="submit" form="create-ticket-form" loading={submitting}>Submit Ticket</Button>
        </>
      )}
    >
        <form id="create-ticket-form" onSubmit={handleSubmit} noValidate>
          <fieldset disabled={submitting} className="space-y-4 min-w-0">
            <SegmentedControl label="What do you need help with?" value={type} options={TYPES} onChange={chooseType}
              className="w-full grid! grid-cols-2 max-sm:[&_button]:text-xs max-sm:[&_button]:px-1!" />

            <Field id="ticket-new-title" label="Title" required error={titleError}>
              <Input
                ref={titleInputRef}
                type="text"
                maxLength={150}
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (titleError && e.target.value.trim()) setTitleError(null);
                }}
                placeholder={type === 'issue' ? 'E.g., Laptop screen flickering' : 'E.g., Need a second monitor'}
              />
            </Field>

            {type === 'issue' ? (
              <Field id="ticket-new-asset" label="Which device? (optional)">
                <Select value={assetId} disabled={context === 'loading' && !assetId} onChange={(e) => setAssetId(e.target.value)}>
                  <option value="">{context === 'loading' ? 'Loading devices…' : 'No device selected'}</option>
                  {assetId && !myAssets.some(a => String(a.id) === String(assetId)) && <option value={assetId}>Selected device #{assetId}</option>}
                  {myAssets.map(asset => (
                    <option key={asset.id} value={asset.id}>{[asset.name, asset.assetTag, asset.serialNumber].filter(Boolean).join(' · ')}</option>
                  ))}
                </Select>
              </Field>
            ) : (
              <Field id="ticket-new-category" label="What do you need? (optional)" hint="Pick from the list or type what you need if it isn't there.">
                {/* Pick a category from the list, or type anything else. */}
                <Input
                  type="text"
                  list="ticket-new-category-options"
                  value={requestText}
                  onChange={(e) => setRequestText(e.target.value)}
                  maxLength={100}
                  autoComplete="off"
                  placeholder="E.g. Monitor or Ergonomic chair"
                />
              </Field>
            )}
            {context === 'failed' && (
              <div role="status" className="flex items-center gap-2 text-xs text-secondary">
                {type === 'issue' ? 'Couldn’t load devices. You can describe yours below.' : 'Suggestions unavailable. Type the item name instead.'}
                <Button size="sm" variant="secondary" onClick={() => { setContext('loading'); setRetry(n => n + 1); }}>Retry</Button>
              </div>
            )}
            <datalist id="ticket-new-category-options">
              {categories.map(cat => (
                <option key={cat.id} value={cat.name} />
              ))}
            </datalist>

            <Field id="ticket-new-description" label="Details (optional)">
              <Textarea
                rows={3}
                maxLength={2000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={type === 'issue' ? 'What happened? What have you tried?' : 'What will you use it for, and when do you need it?'}
              />
            </Field>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field id="ticket-new-priority" label="Priority" hint={PRIORITY_HINT[priority]}>
                <Select value={priority} onChange={(e) => setPriority(e.target.value)}>
                  {PRIORITIES.map((p) => (
                    <option key={p.value} value={p.value}>{p.label}</option>
                  ))}
                </Select>
              </Field>
              <Field id="ticket-new-department" label="Goes to" hint={QUEUE_HINTS[targetAdminType]}>
                <Select
                  value={targetAdminType}
                  onChange={(e) => { setTargetAdminType(e.target.value); setDepartmentChosen(true); }}
                >
                  {queues.map((queue) => (
                    <option key={queue} value={queue}>{queueLabel(queue)}</option>
                  ))}
                </Select>
              </Field>
            </div>
          </fieldset>
        </form>
    </DraftModal>
  );
};

export default function CreateTicketModal(props) {
  return props.isOpen ? <TicketForm {...props} /> : null;
}
