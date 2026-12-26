//! Collects rows while the replay streams past, then joins them once every object is known.

use std::collections::{BTreeMap, HashMap, HashSet};

use serde::Serialize;
use vrfkit::gameplay::{
    GameplayKind, native_event, round_phase_event, round_result_events, spawned_character_observation,
};
use vrfkit::{EventChunk, FieldRecord, FieldValue, MovementWire, ReplayRecords, ReplaySummary};

const TICKS_PER_MS: f64 = 0.128;
/// Longest stall whose late samples are still spread over the ticks they belong to.
const MAX_CATCH_UP: u32 = 64;

const SHOT: &str = "ReplayPlayContinuousEffectAtLocation.";
const DAMAGE: [&str; 2] = ["MulticastNotifyDamage_Point.", "MulticastNotifyDamage_Base."];

#[derive(Serialize)]
pub struct Report {
    branch: String,
    map: String,
    #[serde(rename = "ticksPerSecond")]
    ticks_per_second: u32,
    /// Movement rows that follow the JSON.
    samples: usize,
    players: Vec<Player>,
    /// Round phase changes: 2 reset, 3 buy phase, 4 fighting starts, 5 round decided, 6 side switch.
    phases: Vec<Phase>,
    results: Vec<RoundResult>,
    held: Vec<Held>,
    shots: Vec<Shot>,
    damage: Vec<Damage>,
    deaths: Vec<Death>,
    revives: Vec<Revive>,
    /// The game's own scoreboard at the end of the file.
    scores: Vec<Score>,
}

#[derive(Serialize)]
struct Revive {
    tick: u32,
    player: u32,
}

#[derive(Serialize)]
struct Score {
    player: u32,
    kills: i64,
    deaths: i64,
}

#[derive(Serialize)]
struct Player {
    id: u32,
    /// 0 is the red team, 1 the blue team.
    team: Option<u8>,
    bodies: Vec<Body>,
}

#[derive(Serialize)]
struct Body {
    tick: u32,
    id: u32,
    class: String,
}

#[derive(Serialize)]
struct Phase {
    tick: u32,
    phase: u8,
}

#[derive(Serialize)]
struct RoundResult {
    tick: u32,
    round: usize,
    winner: Option<String>,
    #[serde(rename = "winnerRole")]
    winner_role: Option<String>,
}

#[derive(Serialize)]
struct Held {
    tick: u32,
    body: u32,
    class: String,
}

#[derive(Serialize)]
struct Shot {
    tick: u32,
    body: u32,
    class: String,
    origin: Option<[f32; 3]>,
    /// Angle between where the player aimed and where the first projectile went, in degrees.
    #[serde(rename = "offAim")]
    off_aim: Option<f32>,
}

#[derive(Serialize)]
struct Damage {
    tick: u32,
    /// The damaged body, or 0 for things that are not characters.
    victim: u32,
    /// The attacking player, or 0 for the world.
    attacker: u32,
    amount: f64,
    /// 1 is the head.
    region: i64,
    killed: bool,
    class: String,
    /// What dealt the damage when no weapon is named, such as a grenade or the spike.
    causer: String,
}

#[derive(Serialize)]
struct Death {
    tick: u32,
    killer: u32,
    victim: u32,
}

/// One remote call, gathered from consecutive rows that share a prefix.
struct Call {
    tick: u32,
    damage: bool,
    values: HashMap<String, FieldValue>,
}

struct Sample {
    tick: u32,
    body: u32,
    x: i16,
    y: i16,
    z: i16,
    speed: u16,
    yaw: i16,
    keys: u8,
    flags: u8,
}

#[derive(Default)]
pub struct Collector {
    samples: Vec<Sample>,
    /// Samples of the packet being read, held back until their order is known.
    pending: Vec<(u32, u32, Sample)>,
    last_tick: HashMap<u32, u32>,
    classes: HashMap<u32, String>,
    bodies: Vec<(u32, u32, u32)>,
    teams: HashMap<u32, u8>,
    phases: Vec<Phase>,
    results: Vec<RoundResult>,
    held: Vec<(u32, u32, u32)>,
    calls: Vec<Call>,
    deaths: Vec<Death>,
    revives: Vec<Revive>,
    scores: BTreeMap<u32, (i64, i64)>,
}

fn tick(time_ms: u32) -> u32 {
    (f64::from(time_ms) * TICKS_PER_MS).round() as u32
}

impl Collector {
    pub fn event(&mut self, chunk: &EventChunk<'_>) {
        if let Ok(Some(event)) = native_event(chunk) {
            if let GameplayKind::CharacterDeath { killer, victim } = event.kind {
                self.deaths.push(Death {
                    tick: tick(event.time_ms()),
                    killer: killer.net_guid,
                    victim: victim.net_guid,
                });
            }
        }
    }

    pub fn records(&mut self, batch: &ReplayRecords<'_>) {
        for actor in batch.actors {
            if let Some(class) = &actor.class_path {
                self.classes.insert(actor.actor_net_guid, class.clone());
            }
        }
        let wires = batch.movement_wire.unwrap_or(&[]);
        for (m, wire) in batch.movement.iter().zip(wires) {
            self.pending.push((
                m.character_net_guid,
                m.timestamp,
                Sample {
                    tick: tick(m.time_ms),
                    body: m.character_net_guid,
                    x: m.pos_x.round() as i16,
                    y: m.pos_y.round() as i16,
                    z: m.pos_z.round() as i16,
                    speed: (m.vel_x.hypot(m.vel_y) * 10.0).round() as u16,
                    yaw: (signed_angle(m.yaw) * 10.0).round() as i16,
                    keys: keys(wire, m.yaw),
                    flags: flags(wire),
                },
            ));
        }
        self.flush_movement();

        for result in round_result_events(batch.fields).items {
            self.results.push(RoundResult {
                tick: tick(result.source.time_ms),
                round: result.index,
                winner: result.winning_team,
                winner_role: result.winning_team_role,
            });
        }
        let mut call: Option<(usize, u32, Option<u32>, Call)> = None;
        for field in batch.fields {
            self.field(field);
            self.call_row(field, &mut call);
        }
        self.calls.extend(call.map(|c| c.3));
    }

    /// Several samples can arrive together after a stall. The newest belongs to the packet's own
    /// time, and the others to the ticks before it.
    fn flush_movement(&mut self) {
        let mut newest: HashMap<u32, u32> = HashMap::new();
        for (body, stamp, _) in &self.pending {
            let n = newest.entry(*body).or_insert(*stamp);
            *n = (*n).max(*stamp);
        }
        for (body, stamp, mut sample) in self.pending.drain(..) {
            let late = newest[&body] - stamp;
            if late > MAX_CATCH_UP {
                continue;
            }
            sample.tick = sample.tick.saturating_sub(late);
            // Never rewrite a tick that an earlier packet already covered.
            if late > 0 && self.last_tick.get(&body).is_some_and(|t| sample.tick <= *t) {
                continue;
            }
            self.samples.push(sample);
        }
        for body in newest.into_keys() {
            if let Some(last) = self.samples.iter().rev().find(|s| s.body == body) {
                self.last_tick.insert(body, last.tick);
            }
        }
    }

    fn field(&mut self, field: &FieldRecord) {
        let now = tick(field.time_ms);
        if let Ok(Some(spawn)) = spawned_character_observation(field) {
            let (player, body) = (field.actor_net_guid, spawn.character.net_guid);
            if body != 0 {
                self.bodies.push((now, player, body));
            }
        }
        if let Ok(Some(event)) = round_phase_event(field) {
            if let GameplayKind::RoundPhaseObserved(phase) = event.kind {
                self.phases.push(Phase { tick: now, phase: phase.wire_value() });
            }
        }
        match (&*field.group_path, field.field_name.as_deref()) {
            ("/Script/ShooterGame.AresInventory", Some("NewCurrentEquippable" | "CurrentEquippable")) => {
                if let Some(item) = field.value_i64() {
                    self.held.push((now, field.actor_net_guid, item as u32));
                }
            }
            ("/Script/ShooterGame.BombTeamComponent", Some("241")) => {
                if let Some(&team @ 0..=1) = field.raw_bits.as_ref().and_then(|b| b.first()) {
                    self.teams.insert(field.actor_net_guid, team);
                }
            }
            ("/Game/GameModes/Bomb/BombGameState.BombGameState_C_ClassNetCache", Some("MulticastReceivePlayerResurrectEvent.ResurrectedPlayer")) => {
                if let Some(player) = field.value_i64() {
                    self.revives.push(Revive { tick: now, player: player as u32 });
                }
            }
            (_, Some(name @ ("AggregateKills" | "AggregateDeaths"))) => {
                if let Some(value) = field.value_i64() {
                    let score = self.scores.entry(field.actor_net_guid).or_default();
                    *(if name == "AggregateKills" { &mut score.0 } else { &mut score.1 }) = value;
                }
            }
            _ => {}
        }
    }

    fn call_row(&mut self, field: &FieldRecord, open: &mut Option<(usize, u32, Option<u32>, Call)>) {
        let name = field.field_name.as_deref().unwrap_or("");
        let found = [SHOT, DAMAGE[0], DAMAGE[1]]
            .iter()
            .enumerate()
            .find_map(|(i, p)| name.strip_prefix(p).map(|member| (i, member)));
        let Some((kind, member)) = found else {
            self.calls.extend(open.take().map(|c| c.3));
            return;
        };
        let same = open.as_ref().is_some_and(|(k, actor, object, call)| {
            *k == kind
                && *actor == field.actor_net_guid
                && *object == field.object_net_guid
                && !call.values.contains_key(member)
        });
        if !same {
            self.calls.extend(open.take().map(|c| c.3));
            let call = Call { tick: tick(field.time_ms), damage: kind > 0, values: HashMap::new() };
            *open = Some((kind, field.actor_net_guid, field.object_net_guid, call));
        }
        if let Some((_, _, _, call)) = open {
            call.values.insert(member.to_owned(), field.value.clone());
        }
    }

    pub fn finish(mut self, summary: &ReplaySummary) -> (Report, Vec<u8>) {
        let outer: HashMap<u32, u32> =
            summary.net_guids.iter().filter_map(|g| Some((g.net_guid, g.outer_net_guid?))).collect();
        let is_body: HashSet<u32> = self.bodies.iter().map(|b| b.2).collect();
        let class = |id: u32| self.classes.get(&id).cloned().unwrap_or_default();

        let mut ids: Vec<u32> = self.bodies.iter().map(|b| b.1).collect();
        ids.sort_unstable();
        ids.dedup();
        let players = ids
            .into_iter()
            .map(|id| Player {
                id,
                team: self.teams.get(&id).copied(),
                bodies: self
                    .bodies
                    .iter()
                    .filter(|b| b.1 == id)
                    .map(|&(tick, _, body)| Body { tick, id: body, class: class(body) })
                    .collect(),
            })
            .collect();

        let mut shots = Vec::new();
        let mut damage = Vec::new();
        for call in &self.calls {
            if call.damage {
                damage.push(Damage {
                    tick: call.tick,
                    victim: call.id("Character"),
                    attacker: call.id("DamagerPlayerState"),
                    amount: call.number("DamageTaken"),
                    region: call.values.get("RegionalDamage").and_then(as_i64).unwrap_or(0),
                    killed: matches!(call.values.get("bDamageKilledTarget"), Some(FieldValue::Bool(true))),
                    class: class(call.id("EquippableUsed")),
                    causer: class(call.id("DamageCauser")),
                });
                continue;
            }
            // The numbers that label these objects change between builds, so go by what each one is.
            let objects = call.object_values();
            let Some(&body) = objects.iter().find(|id| is_body.contains(id)) else { continue };
            let gun = objects.iter().filter_map(|id| outer.get(id)).map(|id| class(*id)).find(|c| c.contains("/Gun"));
            let Some(gun) = gun else { continue };
            shots.push(Shot { tick: call.tick, body, class: gun, origin: call.origin(), off_aim: call.off_aim() });
        }

        let held = self
            .held
            .iter()
            .filter(|h| is_body.contains(&h.1))
            .map(|&(tick, body, item)| Held { tick, body, class: class(item) })
            .collect();

        self.samples.retain(|s| is_body.contains(&s.body));
        self.samples.sort_by_key(|s| (s.body, s.tick));
        let header = &summary.metadata.header;
        let report = Report {
            branch: header.replay_version.branch.clone(),
            map: header.level_names_and_times.first().map(|l| l.0.clone()).unwrap_or_default(),
            ticks_per_second: 128,
            samples: self.samples.len(),
            players,
            phases: self.phases,
            results: self.results,
            held,
            shots,
            damage,
            deaths: self.deaths,
            revives: self.revives,
            scores: self.scores.into_iter().map(|(player, (kills, deaths))| Score { player, kills, deaths }).collect(),
        };
        (report, columns(&self.samples))
    }
}

impl Call {
    fn id(&self, name: &str) -> u32 {
        self.values.get(name).and_then(as_i64).unwrap_or(0) as u32
    }

    fn number(&self, name: &str) -> f64 {
        match self.values.get(name) {
            Some(FieldValue::F64(v)) => *v,
            _ => 0.0,
        }
    }

    fn object_values(&self) -> Vec<u32> {
        let Some(FieldValue::Str(text)) = self.values.get("ObjectValues") else { return Vec::new() };
        let Ok(list) = serde_json::from_str::<Vec<serde_json::Value>>(text) else { return Vec::new() };
        list.iter().filter_map(|v| v.get("value")?.as_u64()).map(|v| v as u32).collect()
    }

    /// The muzzle position, sent under the unnamed field 248 as "(x,y,z)".
    fn origin(&self) -> Option<[f32; 3]> {
        self.triple("248", "(")
    }

    /// The aim is sent under the unnamed field 249 as "rot(pitch,yaw,roll)", and every projectile's
    /// direction as a vector.
    fn off_aim(&self) -> Option<f32> {
        let [pitch, yaw, _] = self.triple("249", "rot(")?.map(f32::to_radians);
        let aim = [pitch.cos() * yaw.cos(), pitch.cos() * yaw.sin(), pitch.sin()];
        let Some(FieldValue::Str(text)) = self.values.get("VectorValues") else { return None };
        let list: Vec<serde_json::Value> = serde_json::from_str(text).ok()?;
        let first = list.first()?.get("value")?;
        let axis = |name: &str| Some(first.get(name)?.as_f64()? as f32);
        let shot = [axis("x")?, axis("y")?, axis("z")?];
        // The distance between two unit vectors keeps small angles exact, unlike their dot product.
        let gap = aim.iter().zip(shot).map(|(a, b)| (a - b).powi(2)).sum::<f32>().sqrt();
        Some((2.0 * (gap / 2.0).min(1.0).asin()).to_degrees())
    }

    fn triple(&self, name: &str, open: &str) -> Option<[f32; 3]> {
        let Some(FieldValue::Str(text)) = self.values.get(name) else { return None };
        let parts: Vec<f32> = text
            .strip_prefix(open)?
            .trim_end_matches(')')
            .split(',')
            .filter_map(|p| p.trim().parse().ok())
            .collect();
        parts.try_into().ok()
    }
}

fn as_i64(value: &FieldValue) -> Option<i64> {
    match value {
        FieldValue::I64(v) => Some(*v),
        _ => None,
    }
}

fn signed_angle(degrees: f32) -> f32 {
    (degrees + 180.0).rem_euclid(360.0) - 180.0
}

/// The replay stores the direction the player asked to move in, not the keys. Comparing it with
/// the view direction gives the W, A, S and D combination that produces it.
fn keys(wire: &MovementWire, yaw: f32) -> u8 {
    const EIGHTHS: [u8; 8] = [1, 1 | 8, 8, 4 | 8, 4, 2 | 4, 2, 1 | 2];
    let word = |n: u32| f32::from((wire.rotation_input >> (16 * n)) as u16) - 32768.0;
    let (x, y) = (word(0), word(1));
    let mut keys = 0;
    if x.hypot(y) > 1000.0 {
        let turn = (y.atan2(x).to_degrees() - yaw).rem_euclid(360.0);
        keys = EIGHTHS[(turn / 45.0).round() as usize % 8];
    }
    if wire.rotation_yaw_multiplier & 2 != 0 {
        keys |= 16;
    }
    if wire.rotation_yaw_multiplier & 16 != 0 {
        keys |= 32;
    }
    keys
}

fn flags(wire: &MovementWire) -> u8 {
    let air = if wire.unused_byte == 3 { 2 } else { 0 };
    let crouched = if wire.rotation_yaw_multiplier & 2 != 0 { 4 } else { 0 };
    air | crouched
}

/// Column by column: tick and body as u32, x, y, z as i16, speed as u16 (tenths), yaw as i16
/// (tenths of a degree), then keys and flags as u8. Longer types first keeps every column aligned.
fn columns(samples: &[Sample]) -> Vec<u8> {
    let mut out = Vec::with_capacity(samples.len() * 20);
    samples.iter().for_each(|s| out.extend_from_slice(&s.tick.to_le_bytes()));
    samples.iter().for_each(|s| out.extend_from_slice(&s.body.to_le_bytes()));
    samples.iter().for_each(|s| out.extend_from_slice(&s.x.to_le_bytes()));
    samples.iter().for_each(|s| out.extend_from_slice(&s.y.to_le_bytes()));
    samples.iter().for_each(|s| out.extend_from_slice(&s.z.to_le_bytes()));
    samples.iter().for_each(|s| out.extend_from_slice(&s.speed.to_le_bytes()));
    samples.iter().for_each(|s| out.extend_from_slice(&s.yaw.to_le_bytes()));
    out.extend(samples.iter().map(|s| s.keys));
    out.extend(samples.iter().map(|s| s.flags));
    out
}
