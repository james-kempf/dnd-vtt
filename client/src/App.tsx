import { Navigate, Route, createBrowserRouter, createRoutesFromElements } from 'react-router-dom';
import SheetWindow from './pages/SheetWindow';
import Lobby from './pages/Lobby';
import Campaign from './pages/Campaign';
import Table from './pages/Table';
import Characters from './pages/Characters';
import Builder from './pages/Builder';
import Sheet from './pages/Sheet';
import Bestiary from './pages/Bestiary';
import Scenes from './pages/Scenes';
import Spells from './pages/Spells';
import Items from './pages/Items';
import Homebrew from './pages/Homebrew';
import Settings from './pages/Settings';

// A data router, so a page can block navigation (Homebrew's unsaved form, browser Back included).
export const router = createBrowserRouter(createRoutesFromElements(
  <>
    <Route path="/" element={<Lobby />} />
    <Route path="/c/:campaignId" element={<Campaign />}>
      <Route index element={<Navigate to="table" replace />} />
      <Route path="table" element={<Table />} />
      <Route path="characters" element={<Characters />} />
      <Route path="characters/new" element={<Builder />} />
      <Route path="characters/:charId" element={<Sheet />} />
      <Route path="bestiary" element={<Bestiary />} />
      <Route path="spells" element={<Spells />} />
      <Route path="items" element={<Items />} />
      <Route path="homebrew" element={<Homebrew />} />
      <Route path="scenes" element={<Scenes />} />
      <Route path="settings" element={<Settings />} />
    </Route>
    <Route path="/c/:campaignId/sheet/:charId" element={<SheetWindow />} />
    <Route path="*" element={<Navigate to="/" replace />} />
  </>,
));
