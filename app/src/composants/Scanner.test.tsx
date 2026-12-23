import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ChampScan } from './Scanner';
it('garde la frappe même si la valeur enregistrée revient en retard', () => {
  let livrer = () => {};
  function Essai() { const [v, setV] = useState('AB'); return <ChampScan libelle="N°" valeur={v} change={(x) => { livrer = () => setV(x); }} />; }
  render(<Essai />); const c = screen.getByLabelText('N°') as HTMLInputElement; fireEvent.focus(c);
  fireEvent.change(c, { target: { value: 'AB1' } }); expect(c.value).toBe('AB1'); const tard = livrer; fireEvent.change(c, { target: { value: 'AB12' } }); act(() => tard()); expect(c.value).toBe('AB12');
});
