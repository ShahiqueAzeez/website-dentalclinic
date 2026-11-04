'use strict';
/**
 * MongoDB data models (Mongoose). These are the persisted shapes for people,
 * rescue requests, zones and disasters. Defaults are applied by the domain
 * factories in ../services/factories.js so the in-memory store and MongoDB
 * hold identical documents. Timestamps are ISO strings for the same reason.
 */
const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const { Schema } = mongoose;

const id = { type: String, default: () => randomUUID() };
const opts = { versionKey: false, minimize: false };

const LocationFix = new Schema({
  lat: Number,
  lng: Number,
  accuracyM: { type: Number, default: null },
  source: { type: String, enum: ['gps', 'network', 'last_known', 'reported', 'simulated'] },
  timestamp: String,
}, { _id: false });

const Point = new Schema({ lat: Number, lng: Number }, { _id: false });

const UserSchema = new Schema({
  _id: id,
  name: String,
  phone: { type: String, unique: true, index: true },
  role: { type: String, enum: ['authority', 'rescue', 'citizen'], index: true },
  passwordHash: String,
  teamName: String,
  personId: String,
  pushTokens: [{ _id: false, token: String, platform: String }],
  createdAt: String,
  updatedAt: String,
}, opts);

const PersonSchema = new Schema({
  _id: id,
  userId: { type: String, default: null, index: true },
  name: String,
  phone: { type: String, default: null },
  kind: { type: String, enum: ['citizen', 'rescue_team'] },
  origin: { type: String, enum: ['app', 'family_report', 'community_report', 'simulated'] },
  selfStatus: { type: String, enum: ['unknown', 'safe', 'need_help', 'sos', 'rescued'] },
  verified: Boolean,
  lastLocation: { type: LocationFix, default: null },
  // REFERENCE ONLY: a registered home address is never treated as the
  // person's current location (requirement 6).
  homeAddress: { type: new Schema({ text: String, lat: Number, lng: Number }, { _id: false }), default: null },
  markerStatus: String,
  locationStale: Boolean,
  zoneState: String,
  notes: [{ _id: false, at: String, by: String, text: String }],
  createdAt: String,
  updatedAt: String,
}, opts);

const LocationPingSchema = new Schema({
  _id: id,
  personId: { type: String, index: true },
  fix: LocationFix,
  createdAt: String,
  updatedAt: String,
}, opts);

const TimelineEntry = new Schema({ at: String, status: String, by: String, note: String }, { _id: false });

const RescueRequestSchema = new Schema({
  _id: id,
  personId: { type: String, index: true },
  personName: String,
  type: { type: String, enum: ['sos', 'need_help', 'missing_person'] },
  priority: { type: String, enum: ['critical', 'high', 'normal'] },
  status: { type: String, enum: ['pending', 'accepted', 'en_route', 'on_site', 'rescued', 'cancelled'], index: true },
  location: { type: LocationFix, default: null },
  suggestedTeamId: { type: String, default: null },
  assignedTeamId: { type: String, default: null },
  disasterId: { type: String, default: null },
  timeline: [TimelineEntry],
  createdAt: String,
  updatedAt: String,
}, opts);

const ZoneSchema = new Schema({
  _id: id,
  disasterId: { type: String, index: true },
  type: { type: String, enum: ['danger', 'safe'] },
  name: String,
  geometry: { type: { type: String, enum: ['Polygon'] }, coordinates: [[[Number]]] },
  center: Point,
  radiusKm: Number,
  severity: { type: String, default: null },
  createdAt: String,
  updatedAt: String,
}, opts);

const DisasterSchema = new Schema({
  _id: id,
  type: String,
  source: { type: String, enum: ['live', 'simulated', 'simulated_fallback'] },
  mode: { type: String, enum: ['live', 'simulation'] },
  label: String,
  epicenter: Point,
  magnitude: Number,
  severity: String,
  affectedRadiusKm: Number,
  status: { type: String, enum: ['active', 'ended'], index: true },
  startedAt: String,
  feedSummary: [Schema.Types.Mixed],
  createdAt: String,
  updatedAt: String,
}, opts);

const AlertSchema = new Schema({
  _id: id,
  disasterId: String,
  severity: String,
  title: String,
  body: String,
  voice: { en: String, ta: String },
  createdAt: String,
  updatedAt: String,
}, opts);

const ReportSchema = new Schema({
  _id: id,
  kind: { type: String, enum: ['family_missing', 'community_sighting'] },
  personId: String,
  reporterUserId: String,
  reporterName: String,
  reporterPhone: String,
  description: String,
  lastSeen: { type: LocationFix, default: null },
  createdAt: String,
  updatedAt: String,
}, opts);

const SCHEMAS = {
  users: ['User', UserSchema],
  people: ['Person', PersonSchema],
  locationPings: ['LocationPing', LocationPingSchema],
  requests: ['RescueRequest', RescueRequestSchema],
  zones: ['Zone', ZoneSchema],
  disasters: ['Disaster', DisasterSchema],
  alerts: ['Alert', AlertSchema],
  reports: ['Report', ReportSchema],
};

module.exports = { SCHEMAS };
