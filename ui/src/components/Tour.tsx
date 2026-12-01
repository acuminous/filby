import { Signpost } from 'lucide-preact';
import { useLocation } from 'preact-iso';

import { declineTour, isOffered, startTour } from '../tour';
import type { Server } from '../types';

export function TourButton({ server }: { server: Server }) {
  const { route } = useLocation();
  return (
    <button type="button" class="tour-start" onClick={() => startTour(server, route)}>
      <Signpost size={18} aria-hidden="true" />
      <span>Tour</span>
    </button>
  );
}

export function TourOffer({ server }: { server: Server }) {
  const { route } = useLocation();
  if (!isOffered(server)) return null;
  return (
    <section class="tour-offer" aria-label="Tour">
      <p>Take a tour of {server.name}?</p>
      <div>
        <button type="button" class="btn btn-sm btn-primary" onClick={() => startTour(server, route)}>
          Start tour
        </button>
        <button type="button" class="btn btn-sm btn-ghost" onClick={() => declineTour(server)}>
          Not now
        </button>
      </div>
    </section>
  );
}
