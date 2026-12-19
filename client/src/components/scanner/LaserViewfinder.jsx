import React from 'react';
import { Camera, ScanBarcode } from 'lucide-react';
import Button from '../ui/Button';

export default function LaserViewfinder({ onRetryCamera, requesting, error, onCancel }) {
  return (
    <div className="relative isolate overflow-hidden rounded-2xl bg-[#101d37] text-white text-center px-4 py-6 sm:py-9">
      <div aria-hidden="true" className="absolute inset-0 -z-10 opacity-30 bg-[radial-gradient(#839eee_1px,transparent_1px)] bg-size-[16px_16px] [mask-image:linear-gradient(90deg,black,transparent_35%,transparent_65%,black)]" />
      <ScanBarcode aria-hidden="true" className="size-14 mx-auto text-[#acc6ff]" strokeWidth={1.4} />
      <h2 className="text-lg mt-2 font-semibold">{requesting ? 'Waiting for camera access' : error ? 'Camera unavailable' : 'Scan an asset label'}</h2>
      <p role="status" className="text-sm text-[#ccd9f6] max-w-xs mx-auto mt-1 mb-4">
        {requesting ? 'Allow camera access in your browser or cancel to continue manually.' :
          error || 'Use your camera to read a QR code or barcode.'}
      </p>
      <Button variant="secondary" onClick={requesting ? onCancel : onRetryCamera} className="bg-white! text-[#14213a]! hover:bg-blue-50!">
        <Camera aria-hidden="true" className="size-4" />
        {requesting ? 'Cancel' : error ? 'Try camera again' : 'Start camera'}
      </Button>
    </div>
  );
}
