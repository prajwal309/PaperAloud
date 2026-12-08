import { shortObservationMs } from "./policy";

// All state transitions for an address and paper must run on the same Redis primary.
export const listeningTransaction = `
local operation, id = ARGV[1], ARGV[2]
local time = redis.call('TIME')
local now = time[1] * 1000 + math.floor(time[2] / 1000)
local session, active, requests, votes, dedup, total, challenge = unpack(KEYS)
local day, idle = 86400000, 20000

local function rate(key, ttl)
  local n = redis.call('INCR', key)
  if n == 1 then redis.call('PEXPIRE', key, ttl) end
  return n
end

local function close(status)
  redis.call('DEL', session)
  redis.call('ZREM', active, id)
  return {status}
end

redis.call('ZREMRANGEBYSCORE', active, '-inf', now)
if operation == 'start' then
  local attempts = rate(requests, 60000)
  if attempts > 30 then return {'limited'} end
  if redis.call('EXISTS', dedup) == 1 then return {'duplicate'} end
  local simultaneous = redis.call('ZCARD', active)
  if simultaneous >= 6 then return {'limited'} end
  redis.call('ZREMRANGEBYSCORE', votes, '-inf', now - 3600000)
  if simultaneous >= 3 or attempts > 10 or redis.call('ZCARD', votes) >= 12 then
    if ARGV[3] ~= '1' then return {'challenge'} end
    if not redis.call('SET', challenge, '1', 'PX', 120000, 'NX') then return {'invalid'} end
    if ARGV[4] ~= '1' then return {'challenge'} end
  end
  redis.call('HSET', session, 'issued', now, 'last', now, 'seq', 0, 'wall', 0, 'media', 0)
  redis.call('PEXPIRE', session, idle)
  redis.call('ZADD', active, now + idle, id)
  redis.call('PEXPIRE', active, idle)
  return {'started'}
end

if operation == 'cancel' then return close('closed') end

local state = redis.call('HMGET', session, 'issued', 'last', 'seq', 'wall', 'media')
if not state[1] then return {'expired'} end
if rate(requests, 10000) > 60 then return {'limited'} end
local issued, last, seq, wall, media = tonumber(state[1]), tonumber(state[2]), tonumber(state[3]), tonumber(state[4]), tonumber(state[5])
local nextSeq, nextWall, nextMedia, duration = tonumber(ARGV[3]), tonumber(ARGV[4]), tonumber(ARGV[5]), tonumber(ARGV[6])
local threshold, weight = tonumber(ARGV[7]), tonumber(ARGV[8])
if now - issued >= 900000 or now - last >= idle then return close('expired') end
if nextSeq ~= seq + 1 then return {'replay'} end
if nextWall <= wall or nextMedia <= media or nextMedia - media > (nextWall - wall) * 2 + 20 or nextMedia - media < (nextWall - wall) * 0.5 - 20 then return close('invalid') end
-- Delivery jitter can shift adjacent requests, but the cumulative cap never grows with retries.
if nextWall > now - issued + 750 or nextWall - wall > now - last + 1200 then return close('invalid') end
if duration > 0 and (nextMedia > duration + 50 or duration >= threshold) then return close('invalid') end

local verifiedWall = math.min(nextWall, now - issued)
local regular = nextSeq >= 2 and verifiedWall >= threshold
local short = now - issued >= ${shortObservationMs} and duration > 0 and nextMedia * 5 >= duration * 4 and verifiedWall * 2 >= duration * 0.8
if regular or short then
  if not redis.call('SET', dedup, '1', 'PX', day, 'NX') then return close('duplicate') end
  local increment = redis.pcall('INCRBY', total, weight)
  if type(increment) == 'table' and increment.err then
    redis.call('DEL', dedup)
    return close('unavailable')
  end
  redis.call('ZADD', votes, now, id)
  redis.call('PEXPIRE', votes, 3600000)
  return close('counted')
end
redis.call('HSET', session, 'last', now, 'seq', nextSeq, 'wall', nextWall, 'media', nextMedia)
redis.call('PEXPIRE', session, idle)
redis.call('ZADD', active, now + idle, id)
redis.call('PEXPIRE', active, idle)
return {'pending'}
`;
