import React from 'react';
import {afterEach,test,expect} from 'vitest';
import {cleanup,render,screen} from '@testing-library/react';
import {LoyaltySummary} from '../../src/components/intelligence/LoyaltySummary';
afterEach(cleanup);
test('no identified customers means no percentage',async()=>{
 const summary={businessDay:'2025-01-01',members:4,redemptions:0,customers:0,returningCustomers:0};
 render(<LoyaltySummary token={async()=>'fixture'} fetchImpl={async()=>({ok:true,json:async()=>({ok:true,summary})} as Response)}/>);
 expect(await screen.findByText('Not available')).toBeTruthy();
 expect(screen.getAllByText('0')).toHaveLength(2);
});
