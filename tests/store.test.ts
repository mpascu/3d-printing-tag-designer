import { beforeEach, describe, expect, it } from 'vitest';
import { useStore } from '../src/state/store';

describe('shapes that switch a hanging loop on', () => {
  beforeEach(() => useStore.getState().reset());
  const hole = () => useStore.getState().spec.hole;

  it('gives the sweater a loop the first time it is picked', () => {
    useStore.getState().setShape('sweater');
    expect(hole()).toMatchObject({ enabled: true, style: 'loop', anchor: 'top' });
  });

  it('puts the hole back as it was when another shape is picked', () => {
    useStore.getState().setShape('sweater');
    useStore.getState().setShape('rectangle');
    expect(hole()).toMatchObject({ enabled: false, style: 'inside' });
  });

  it('keeps a hole style the user chose on the sweater', () => {
    useStore.getState().setShape('sweater');
    useStore.getState().setHole({ style: 'inside' });
    useStore.getState().setShape('rectangle');
    expect(hole()).toMatchObject({ enabled: true, style: 'inside' });
  });

  it('remembers that the loop was switched off on the sweater', () => {
    useStore.getState().setShape('sweater');
    useStore.getState().setHole({ enabled: false });
    useStore.getState().setShape('rectangle');
    useStore.getState().setShape('sweater');
    expect(hole().enabled).toBe(false);
  });
});
