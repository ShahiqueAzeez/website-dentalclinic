'use strict';
/**
 * Live Mode: query the real feeds for the selected location. A recent nearby
 * earthquake (USGS or a pushed /api/ingest event) becomes the active
 * disaster. If no live event is available, a simulated earthquake is
 * generated (requirement 3) with source=simulated_fallback, still using real
 * device locations and no simulated people.
 */
class LiveModeService {
  constructor(ctx) { this.ctx = ctx; }

  async preview(point) {
    return this.ctx.feeds.collect(point);
  }

  async scan({ lat, lng, label }) {
    const { feeds, pipeline, simulation } = this.ctx;
    const point = { lat: Number(lat), lng: Number(lng) };
    const readings = await feeds.collect(point);
    const seismic = readings.find((r) => r.category === 'seismic');
    const quake = seismic?.available ? seismic.data?.strongest : null;
    if (quake) {
      await simulation.stop();
      const d = await pipeline.upsertDisaster({
        type: 'earthquake', source: 'live', label: quake.place || label, epicenter: { lat: quake.lat, lng: quake.lng },
        magnitude: quake.magnitude, feedSummary: readings,
      });
      return { usedFallback: false, disasterId: d._id, readings };
    }
    await simulation.start({ center: point, label: `${label || 'Selected area'} (simulated: no live event)`, source: 'simulated_fallback', withSimulatedPeople: false });
    const d = await pipeline.activeDisaster();
    if (d) await this.ctx.store.disasters.update(d._id, { feedSummary: readings });
    return { usedFallback: true, disasterId: d?._id || null, readings };
  }

  /**
   * Generic ingestion endpoint for any other source (requirement 1). If the
   * input carries an event with a magnitude it goes through the pipeline.
   */
  async ingest(input) {
    const reading = {
      category: String(input.category || 'other'), provider: String(input.provider || 'manual'),
      available: true, summary: String(input.summary || ''), data: input.data ?? null,
    };
    const ev = input.event;
    if (ev && Number.isFinite(Number(ev.magnitude)) && Number.isFinite(Number(ev.lat)) && Number.isFinite(Number(ev.lng))) {
      const d = await this.ctx.pipeline.upsertDisaster({
        type: ev.type || 'earthquake', source: 'live', label: ev.label || reading.summary || 'Ingested event',
        epicenter: { lat: Number(ev.lat), lng: Number(ev.lng) }, magnitude: Number(ev.magnitude), feedSummary: [reading],
      });
      return { reading, disasterId: d._id };
    }
    return { reading, disasterId: null };
  }
}

module.exports = { LiveModeService };
