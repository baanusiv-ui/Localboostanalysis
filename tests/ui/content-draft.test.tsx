import React from 'react';
import {test,expect,afterEach} from 'vitest';
import {cleanup,render,screen,fireEvent} from '@testing-library/react';
import {ContentDraft} from '../../src/components/intelligence/ContentDraft';
afterEach(cleanup);
test('drafts preserve edits and export only the reviewed text',()=>{
 render(<ContentDraft/>);
 const create=screen.getByText('Create caption');
 fireEvent.change(screen.getByLabelText('Campaign topic'),{target:{value:'Evening tea'}});
 fireEvent.click(create);
 const area=screen.getByLabelText('Caption draft') as HTMLTextAreaElement;
 expect(area.value).toContain('Evening tea');
 expect(area.value).not.toContain('organic');
 fireEvent.change(area,{target:{value:'பானகம் ☕'}});
 fireEvent.click(create);
 expect(area.value).toBe('பானகம் ☕');
 expect(decodeURIComponent(screen.getByRole('link').getAttribute('href')!)).toBe('data:text/plain;charset=utf-8,பானகம் ☕');
});

test('clearing a local caption retains the topic and enables regeneration',()=>{
 render(<ContentDraft/>);
 fireEvent.change(screen.getByLabelText('Campaign topic'),{target:{value:'Filter coffee'}});
 fireEvent.click(screen.getByText('Create caption'));
 fireEvent.click(screen.getByRole('button',{name:'Clear caption draft'}));
 expect((screen.getByLabelText('Caption draft') as HTMLTextAreaElement).value).toBe('');
 expect((screen.getByLabelText('Campaign topic') as HTMLInputElement).value).toBe('Filter coffee');
 expect(screen.queryByRole('link')).toBeNull();
 expect((screen.getByText('Create caption') as HTMLButtonElement).disabled).toBe(false);
});
