import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Account } from './pages/Account';
import { Admin } from './pages/Admin';
import { Auth } from './pages/Auth';
import { Board } from './pages/Board';
import { BoardSettings } from './pages/BoardSettings';
import { Boards } from './pages/Boards';
import { Landing } from './pages/Landing';
import { Cgu } from './pages/legal/Cgu';
import { Confidentialite } from './pages/legal/Confidentialite';
import { LegalIndex } from './pages/legal/LegalIndex';
import { MentionsLegales } from './pages/legal/MentionsLegales';
import { NotFound } from './pages/NotFound';

// Dark shell (index.html sets class="dark"); zinc monochrome tokens in index.css.
export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/auth" element={<Auth />} />
        <Route path="/boards" element={<Boards />} />
        <Route path="/account" element={<Account />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="/legal" element={<LegalIndex />} />
        <Route path="/legal/mentions-legales" element={<MentionsLegales />} />
        <Route path="/legal/confidentialite" element={<Confidentialite />} />
        <Route path="/legal/cgu" element={<Cgu />} />
        <Route path="/b/:token" element={<Board />} />
        <Route path="/b/:token/settings" element={<BoardSettings />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </BrowserRouter>
  );
}
