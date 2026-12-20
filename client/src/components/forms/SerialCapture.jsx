import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { checkSerialExists, scanSerial } from '../../api/assetsApi';
import { useAuth } from '../../context/AuthContext';
import useScanner from '../../hooks/useScanner';
import WebcamFeed from '../scanner/WebcamFeed';
import LaserViewfinder from '../scanner/LaserViewfinder';
import Button from '../ui/Button';
import Modal from '../ui/Modal';
import Field, { Input } from '../ui/Field';

export default function SerialCapture({ title, onAccept, onClose }) {
  const { hasPermission } = useAuth();
  const canScan = hasPermission('scanner:read');
  const [manual, setManual] = useState('');
  const [error, setError] = useState('');
  const [match, setMatch] = useState(null);
  const [checking, setChecking] = useState(false);
  const pending = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  const verify = useCallback(async text => {
    const serial = text.trim();
    if (!serial || pending.current || !active.current) return;
    pending.current = true;
    setChecking(true);
    setMatch(null);
    setError('');
    setManual(serial);
    try {
      let existing;
      if (canScan) {
        try {
          existing = (await scanSerial(serial)).data.data;
        } catch (err) {
          if (err.response?.status === 404) existing = null;
        }
      }
      // Staff allowed to create but not look up assets can still check uniqueness.
      if (existing === undefined) existing = await checkSerialExists(serial);
      if (!active.current) return;
      if (existing) {
        setError('This device is already registered.');
        setMatch(existing.id);
      } else {
        onAccept(serial);
      }
    } catch {
      if (active.current) setError('Could not verify this serial. Try again or enter it on the asset form.');
    } finally {
      pending.current = false;
      if (active.current) setChecking(false);
    }
  }, [canScan, onAccept]);

  const camera = useScanner({ onDecode: verify, autoStart: true, paused: checking || Boolean(manual) });
  const close = () => {
    active.current = false;
    onClose();
  };
  return (
    <Modal isOpen title={title} onClose={close} fitViewport footer={<>
      <Button variant="secondary" onClick={close}>Cancel</Button>
      <Button type="submit" form="capture-serial" disabled={!manual.trim()} loading={checking}>Use serial</Button>
    </>}>
      <div className="space-y-4">
        <p className="text-sm text-secondary">Scan the manufacturer’s barcode or enter the serial below.</p>
        {camera.cameraAvailable && camera.isScanning
          ? <WebcamFeed videoRef={camera.videoRef} onStop={camera.stopScanner} />
          : <LaserViewfinder requesting={camera.requesting} error={camera.cameraError} onCancel={camera.stopScanner} onRetryCamera={camera.startScanner} />}
        <form id="capture-serial" onSubmit={e => { e.preventDefault(); verify(manual); }}>
          <Field id="manual-serial" label="Enter serial number" error={error}
            hint={manual && !checking ? 'Clear the field to resume scanning.' : undefined}>
            <Input value={manual} readOnly={checking} autoComplete="off" onChange={event => {
              setManual(event.target.value);
              setError('');
              setMatch(null);
            }} />
          </Field>
          {match && hasPermission('assets:read') && <Link to={`/inventory/${match}`} target="_blank" rel="noopener noreferrer"
            className="mt-2 inline-block text-sm text-accent underline">Open existing asset in a new tab</Link>}
        </form>
      </div>
    </Modal>
  );
}
