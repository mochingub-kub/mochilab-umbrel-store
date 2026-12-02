import {CHANNELS} from '../review-20261112/test-source/lib/channels.mjs';
import {EVE_CHANNEL} from './eve.mjs';

export const salesChannels=[...CHANNELS,EVE_CHANNEL,'Other'];

export function parseChannel(value) {
  if(value==null||value==='all') return 'all';
  const names=new Set(value.split(','));
  if([...names].some(name=>!salesChannels.includes(name))) return null;
  return names.size===salesChannels.length?'all':salesChannels.filter(name=>names.has(name)).join(',');
}

export const selectedChannels=channel=>channel==='all'?salesChannels:channel.split(',');
export const includesChannel=(scope,channel)=>scope==='all'||selectedChannels(scope).includes(channel);

export function channelWhere(channel,column='channel') {
  if(channel==='all') return {sql:'',args:[]};
  const args=selectedChannels(channel);
  return {sql:`AND ${column} IN (${args.map(()=>'?').join(',')})`,args};
}
