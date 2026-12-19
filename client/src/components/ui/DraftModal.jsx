import React, { useEffect, useState } from 'react';
import Modal from './Modal';
import Button from './Button';

export function DiscardDialog({ open, keep, discard }) {
  return (
    <Modal isOpen={open} onClose={keep} fitViewport title="Discard changes?" maxWidth="max-w-md"
      footer={<>
        <Button data-autofocus variant="secondary" onClick={keep}>Keep editing</Button>
        <Button variant="danger" onClick={discard}>Discard</Button>
      </>}>
      <p className="text-sm text-secondary">Your unsaved changes will be lost.</p>
    </Modal>
  );
}

// Save handlers call onClose directly. All dismissal paths share requestClose.
export default function DraftModal({ dirty, busy, isOpen, onClose, footer, ...props }) {
  const [confirming, setConfirming] = useState(false);
  if (!isOpen && confirming) setConfirming(false);
  // Reloading or closing the tab asks first too.
  const guarding = Boolean(isOpen && dirty);
  useEffect(() => {
    if (!guarding) return undefined;
    const warn = event => {
      // A sign-out reload (expired session) has nothing left to save.
      if (!sessionStorage.getItem('token')) return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [guarding]);
  const requestClose = () => {
    if (busy) return;
    if (dirty) setConfirming(true);
    else onClose();
  };
  return (
    <>
      <Modal {...props} fitViewport isOpen={isOpen} onClose={requestClose} footer={footer(requestClose)} />
      <DiscardDialog open={isOpen && confirming} keep={() => setConfirming(false)}
        discard={() => { setConfirming(false); onClose(); }} />
    </>
  );
}
