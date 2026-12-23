// The demo shown on the home page when the app is opened: a few screenshots of the app, one feature each.
// The screenshots are static files in client/public/tour (1536 x 864 WebP, invented demo data and SRD content only).
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight } from '../ui/icons';
import { useStore } from '../lib/store';
import { Button, Caption, Checkbox, Column, Dialog, H3, P, Row, cx } from '../ui';

const PAGES = [
  {
    image: 'home', title: 'Gather your table',
    text: 'Create a campaign, then run it as GM or join as a player. Everyone on your home network can join from a browser.',
    alt: 'The home page, listing three campaigns with Run as GM and Play buttons.',
  },
  {
    image: 'map', title: 'Play on a shared map',
    text: 'Upload a battlemap, line up the grid and move tokens. Everyone sees each move as it happens.',
    alt: 'A dungeon battlemap with character, goblin, wolf and ogre tokens, and the drawing and measuring tools below it.',
  },
  {
    image: 'fog', title: 'Keep the dark a secret',
    text: 'With dynamic fog, players see only what their characters can. Walls, doors and torchlight shape the view.',
    alt: 'A player’s view of a dungeon: the lit rooms and corridor around the party are visible, the rest of the map is dark.',
  },
  {
    image: 'dice', title: 'Roll dice and track turns',
    text: 'Throw 3D dice the whole table can see. The log keeps each result, and the initiative list shows whose turn it is.',
    alt: 'Two red dice on the map beside the initiative order, with the roll results in the log.',
  },
  {
    image: 'sheet', title: 'Build your character',
    text: 'Create a hero step by step and level up from the sheet. Modifiers, armor class and attacks are worked out for you.',
    alt: 'The character sheet of a level 5 half-orc fighter, with ability scores, skills, hit points and attacks.',
  },
  {
    image: 'bestiary', title: 'Look it up or make your own',
    text: 'Search monsters, spells and items, and place monsters straight on the map. Add homebrew for your campaign.',
    alt: 'The bestiary filtered by name, with the stat block of an adult red dragon open beside the list.',
  },
] as const;

const TOUR = {
  // 16:9 at full width, narrower in a short window so the buttons below stay in view. The fixed ratio holds the space while images load.
  frame: 'relative mx-auto w-full max-w-[max(16rem,calc((88dvh-17rem)*16/9))] aspect-video overflow-hidden rounded-md border border-line-soft bg-panel-2',
  image: 'absolute inset-0 h-full w-full transition-opacity duration-200 motion-reduce:transition-none',
  // Every page's text shares one grid cell, so the dialog keeps the height of the longest at any width.
  stack: 'grid *:col-start-1 *:row-start-1',
  // One width for Next and Done, so the row does not shift on the last page.
  step: 'min-w-24 justify-center',
} as const;

function PageText({ index }: { index: number }) {
  return (
    <Column gap="xs">
      <Caption numeric>{index + 1} of {PAGES.length}</Caption>
      <H3>{PAGES[index].title}</H3>
      <P tone="soft">{PAGES[index].text}</P>
    </Column>
  );
}

export function WelcomeTour({ onClose }: { onClose: () => void }) {
  const hideTour = useStore(s => s.hideTour);
  const setHideTour = useStore(s => s.setHideTour);
  const [page, setPage] = useState(0);
  const backRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLDivElement>(null);
  const last = page === PAGES.length - 1;

  const focusNext = () => nextRef.current?.querySelector('button')?.focus({ preventScroll: true });
  const go = (to: number) => {
    if (to < 0 || to >= PAGES.length) return;
    // Back is disabled on the first page, which would drop its focus.
    if (to === 0 && backRef.current?.contains(document.activeElement)) focusNext();
    setPage(to);
  };

  useEffect(focusNext, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return; // Alt+Left is browser Back
      if (e.key === 'ArrowLeft') go(page - 1);
      else if (e.key === 'ArrowRight') go(page + 1);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [page]);

  return (
    <Dialog title="Welcome to Grimoire" size="lg" trapFocus onClose={onClose}>
      <Column gap="lg">
        {/* All images stay mounted, so each is loaded before its page is opened. */}
        <div className={TOUR.frame}>
          {PAGES.map((p, i) => (
            <img key={p.image} src={`/tour/${p.image}.webp`} alt={p.alt} width={1536} height={864} decoding="sync"
              aria-hidden={i !== page} className={cx(TOUR.image, i === page ? 'opacity-100' : 'opacity-0')} />
          ))}
        </div>
        <div className={TOUR.stack}>
          {PAGES.map((p, i) => <div key={p.image} aria-hidden className="invisible"><PageText index={i} /></div>)}
          <div aria-live="polite" aria-atomic><PageText index={page} /></div>
        </div>
        <Row wrap gap="md" justify="space-between">
          <Checkbox label="Don't show again" checked={hideTour} onChange={e => setHideTour(e.target.checked)} />
          <Row gap="sm" className="ml-auto">
            <div ref={backRef}><Button disabled={page === 0} onClick={() => go(page - 1)}><ArrowLeft size="sm" /> Back</Button></div>
            <div ref={nextRef}>
              <Button variant="primary" className={TOUR.step} onClick={() => (last ? onClose() : go(page + 1))}>
                {last ? 'Done' : <>Next <ArrowRight size="sm" /></>}
              </Button>
            </div>
          </Row>
        </Row>
      </Column>
    </Dialog>
  );
}
