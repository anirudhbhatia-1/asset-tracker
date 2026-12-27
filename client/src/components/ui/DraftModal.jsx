import React, { useContext, useEffect, useState } from 'react';
import { UNSAFE_DataRouterContext as DataRouterContext, useBlocker } from 'react-router-dom';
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

// Browser Back or a link to another page (search works over dialogs) asks
// before dropping the draft. Mounted only while there is one: the router
// allows a single blocker at a time.
const openRecord = location => {
  const params = new URLSearchParams(location.search);
  return params.get('ticket') || params.get('request');
};
function LeaveGuard() {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => (
    // Another page, or another ticket or request on this one.
    (currentLocation.pathname !== nextLocation.pathname
      || Boolean(openRecord(currentLocation) && openRecord(nextLocation) && openRecord(currentLocation) !== openRecord(nextLocation)))
      && nextLocation.pathname !== '/login'
      && Boolean(sessionStorage.getItem('token'))
  ));
  return <DiscardDialog open={blocker.state === 'blocked'} keep={() => blocker.reset?.()} discard={() => blocker.proceed?.()} />;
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
  const inRouter = useContext(DataRouterContext);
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
      {/* Not while saving: the page may move on by itself once it's done. */}
      {guarding && !busy && inRouter && <LeaveGuard />}
    </>
  );
}
