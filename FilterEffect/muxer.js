/* FRAME offline MP4 (ISO-BMFF H.264+AAC) & WebM (EBML VP9/VP8+Opus) muxer. Zero dependencies. */
(function (root) {
  'use strict';

  const encAscii = (s) => {
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
    return out;
  };

  function concatBytes(parts) {
    let total = 0;
    for (const p of parts) total += p.byteLength;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const p of parts) {
      out.set(p, offset);
      offset += p.byteLength;
    }
    return out;
  }

  function u16(v) {
    return new Uint8Array([(v >>> 8) & 0xff, v & 0xff]);
  }

  function u32(v) {
    return new Uint8Array([(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff]);
  }

  function box(type, ...children) {
    const body = concatBytes(children);
    const header = new Uint8Array(8);
    const size = 8 + body.byteLength;
    header[0] = (size >>> 24) & 0xff;
    header[1] = (size >>> 16) & 0xff;
    header[2] = (size >>> 8) & 0xff;
    header[3] = size & 0xff;
    header.set(encAscii(type), 4);
    return concatBytes([header, body]);
  }

  function fullBox(type, version, flags, ...children) {
    const vf = new Uint8Array([
      version & 0xff,
      (flags >>> 16) & 0xff,
      (flags >>> 8) & 0xff,
      flags & 0xff,
    ]);
    return box(type, vf, ...children);
  }

  function makeAacAudioSpecificConfig(sampleRate, channels) {
    const rates = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
    let idx = rates.indexOf(sampleRate);
    if (idx < 0) idx = 3; // 48000 fallback
    const objType = 2; // AAC-LC
    const b0 = (objType << 3) | (idx >> 1);
    const b1 = ((idx & 1) << 7) | ((channels & 0x0f) << 3);
    return new Uint8Array([b0, b1]);
  }

  function encodeDescr(tag, payload) {
    const len = payload.byteLength;
    const sizeBytes = [];
    let v = len;
    do {
      sizeBytes.unshift((v & 0x7f) | (sizeBytes.length ? 0x80 : 0));
      v >>>= 7;
    } while (v > 0);
    return concatBytes([new Uint8Array([tag, ...sizeBytes]), payload]);
  }

  function buildEsds(asc, bitrate = 192000) {
    const decSpec = encodeDescr(0x05, asc);
    const decCfgBody = concatBytes([
      new Uint8Array([
        0x40, // MPEG-4 Audio
        0x15, // AudioStream (5 << 2) | 1
        0x00, 0x00, 0x00, // bufferSizeDB
      ]),
      u32(bitrate),
      u32(bitrate),
      decSpec,
    ]);
    const decCfg = encodeDescr(0x04, decCfgBody);
    const slCfg = encodeDescr(0x06, new Uint8Array([0x02]));
    const esDescr = encodeDescr(
      0x03,
      concatBytes([new Uint8Array([0x00, 0x02, 0x00]), decCfg, slCfg])
    );
    return fullBox('esds', 0, 0, esDescr);
  }

  function buildStts(durations) {
    const runs = [];
    for (const d of durations) {
      const dur = Math.max(1, Math.round(d));
      if (runs.length && runs[runs.length - 1].dur === dur) {
        runs[runs.length - 1].count++;
      } else {
        runs.push({ count: 1, dur });
      }
    }
    const buf = new Uint8Array(4 + runs.length * 8);
    const dv = new DataView(buf.buffer);
    dv.setUint32(0, runs.length);
    for (let i = 0; i < runs.length; i++) {
      dv.setUint32(4 + i * 8, runs[i].count);
      dv.setUint32(8 + i * 8, runs[i].dur);
    }
    return fullBox('stts', 0, 0, buf);
  }

  function buildStss(keyIndices) {
    const buf = new Uint8Array(4 + keyIndices.length * 4);
    const dv = new DataView(buf.buffer);
    dv.setUint32(0, keyIndices.length);
    for (let i = 0; i < keyIndices.length; i++) {
      dv.setUint32(4 + i * 4, keyIndices[i]);
    }
    return fullBox('stss', 0, 0, buf);
  }

  function buildStscSingle() {
    const buf = new Uint8Array(16);
    const dv = new DataView(buf.buffer);
    dv.setUint32(0, 1); // entry count
    dv.setUint32(4, 1); // first chunk
    dv.setUint32(8, 1); // samples per chunk
    dv.setUint32(12, 1); // sample description index
    return fullBox('stsc', 0, 0, buf);
  }

  function buildStsz(sizes) {
    const buf = new Uint8Array(8 + sizes.length * 4);
    const dv = new DataView(buf.buffer);
    dv.setUint32(0, 0);
    dv.setUint32(4, sizes.length);
    for (let i = 0; i < sizes.length; i++) {
      dv.setUint32(8 + i * 4, sizes[i]);
    }
    return fullBox('stsz', 0, 0, buf);
  }

  function buildStco(offsets) {
    const use64 = offsets.some((o) => o > 0xffffffff);
    if (!use64) {
      const buf = new Uint8Array(4 + offsets.length * 4);
      const dv = new DataView(buf.buffer);
      dv.setUint32(0, offsets.length);
      for (let i = 0; i < offsets.length; i++) dv.setUint32(4 + i * 4, offsets[i]);
      return fullBox('stco', 0, 0, buf);
    }
    const buf = new Uint8Array(4 + offsets.length * 8);
    const dv = new DataView(buf.buffer);
    dv.setUint32(0, offsets.length);
    for (let i = 0; i < offsets.length; i++) {
      dv.setUint32(4 + i * 8, Math.floor(offsets[i] / 0x100000000));
      dv.setUint32(8 + i * 8, offsets[i] >>> 0);
    }
    return fullBox('co64', 0, 0, buf);
  }

  const IDENTITY_MATRIX = concatBytes([
    u32(0x00010000), u32(0), u32(0),
    u32(0), u32(0x00010000), u32(0),
    u32(0), u32(0), u32(0x40000000),
  ]);

  function computeDurations(samples, timescale, fallbackUs) {
    const out = [];
    for (let i = 0; i < samples.length; i++) {
      let durUs;
      if (i + 1 < samples.length && samples[i + 1].timestamp > samples[i].timestamp) {
        durUs = samples[i + 1].timestamp - samples[i].timestamp;
      } else if (samples[i].duration > 0) {
        durUs = samples[i].duration;
      } else {
        durUs = fallbackUs;
      }
      out.push(Math.max(1, Math.round((durUs * timescale) / 1e6)));
    }
    return out;
  }

  /**
   * Mux WebCodecs H.264 (+ optional AAC) chunks into a fast-start MP4 Blob.
   */
  function muxMp4({ width, height, fps = 30, videoSamples, videoDescription, audioSamples = [], audioConfig = null }) {
    if (!videoSamples.length) throw Error('인코딩된 영상 프레임이 없습니다');
    if (!videoDescription || !videoDescription.byteLength) {
      throw Error('H.264 avcC 코덱 헤더가 누락되었습니다');
    }

    const videoTimescale = 90000;
    const videoDurations = computeDurations(videoSamples, videoTimescale, Math.round(1e6 / fps));
    const videoTotalTicks = videoDurations.reduce((a, b) => a + b, 0);
    const totalSeconds = videoTotalTicks / videoTimescale;
    const mvhdTimescale = 1000;
    const mvhdDuration = Math.max(1, Math.round(totalSeconds * mvhdTimescale));

    const hasAudio = audioSamples.length > 0 && audioConfig;
    const audioTimescale = hasAudio ? audioConfig.sampleRate : 48000;
    const audioDurations = hasAudio
      ? computeDurations(audioSamples, audioTimescale, Math.round((1024 * 1e6) / audioTimescale))
      : [];
    const audioTotalTicks = audioDurations.reduce((a, b) => a + b, 0);

    const videoKeyIndices = [];
    for (let i = 0; i < videoSamples.length; i++) {
      if (videoSamples[i].isKey) videoKeyIndices.push(i + 1);
    }
    if (!videoKeyIndices.length) videoKeyIndices.push(1);

    const videoSizes = videoSamples.map((s) => s.data.byteLength);
    const audioSizes = audioSamples.map((s) => s.data.byteLength);

    const ftyp = box(
      'ftyp',
      encAscii('isom'),
      u32(0x00000200),
      encAscii('isom'),
      encAscii('iso2'),
      encAscii('avc1'),
      encAscii('mp41')
    );

    const dinf = box('dinf', fullBox('dref', 0, 0, u32(1), fullBox('url ', 0, 1)));

    const avcC = box('avcC', new Uint8Array(videoDescription));
    const colr = box('colr', encAscii('nclx'), u16(1), u16(1), u16(1), new Uint8Array([0]));
    const avc1 = box(
      'avc1',
      new Uint8Array(6),
      u16(1),
      new Uint8Array(16),
      u16(width),
      u16(height),
      u32(0x00480000),
      u32(0x00480000),
      u32(0),
      u16(1),
      new Uint8Array(32),
      u16(0x0018),
      u16(0xffff),
      avcC,
      colr
    );
    const videoStsd = fullBox('stsd', 0, 0, u32(1), avc1);

    let audioStsd = null;
    if (hasAudio) {
      const asc =
        audioConfig.description && audioConfig.description.byteLength
          ? new Uint8Array(audioConfig.description)
          : makeAacAudioSpecificConfig(audioConfig.sampleRate, audioConfig.channels);
      const mp4a = box(
        'mp4a',
        new Uint8Array(6),
        u16(1),
        new Uint8Array(8),
        u16(audioConfig.channels),
        u16(16),
        u16(0),
        u16(0),
        u32((audioConfig.sampleRate << 16) >>> 0),
        buildEsds(asc, audioConfig.bitrate || 192000)
      );
      audioStsd = fullBox('stsd', 0, 0, u32(1), mp4a);
    }

    function buildMoov(videoOffsets, audioOffsets) {
      const mvhd = fullBox(
        'mvhd',
        0,
        0,
        u32(0), u32(0),
        u32(mvhdTimescale),
        u32(mvhdDuration),
        u32(0x00010000),
        u16(0x0100),
        new Uint8Array(10),
        IDENTITY_MATRIX,
        new Uint8Array(24),
        u32(hasAudio ? 3 : 2)
      );

      const videoTkhd = fullBox(
        'tkhd',
        0,
        3,
        u32(0), u32(0),
        u32(1),
        u32(0),
        u32(mvhdDuration),
        new Uint8Array(8),
        u16(0), u16(0), u16(0), u16(0),
        IDENTITY_MATRIX,
        u32((width << 16) >>> 0),
        u32((height << 16) >>> 0)
      );

      const videoMdhd = fullBox(
        'mdhd',
        0,
        0,
        u32(0), u32(0),
        u32(videoTimescale),
        u32(videoTotalTicks),
        u16(0x55c4),
        u16(0)
      );

      const videoHdlr = fullBox(
        'hdlr',
        0,
        0,
        u32(0),
        encAscii('vide'),
        new Uint8Array(12),
        encAscii('VideoHandler\0')
      );

      const videoStbl = box(
        'stbl',
        videoStsd,
        buildStts(videoDurations),
        buildStss(videoKeyIndices),
        buildStscSingle(),
        buildStsz(videoSizes),
        buildStco(videoOffsets)
      );

      const videoTrak = box(
        'trak',
        videoTkhd,
        box(
          'mdia',
          videoMdhd,
          videoHdlr,
          box('minf', fullBox('vmhd', 0, 1, new Uint8Array(8)), dinf, videoStbl)
        )
      );

      const tracks = [videoTrak];

      if (hasAudio) {
        const audioTrackDuration = Math.max(
          1,
          Math.round((audioTotalTicks / audioTimescale) * mvhdTimescale)
        );
        const audioTkhd = fullBox(
          'tkhd',
          0,
          3,
          u32(0), u32(0),
          u32(2),
          u32(0),
          u32(audioTrackDuration),
          new Uint8Array(8),
          u16(0), u16(0), u16(0x0100), u16(0),
          IDENTITY_MATRIX,
          u32(0),
          u32(0)
        );
        const audioMdhd = fullBox(
          'mdhd',
          0,
          0,
          u32(0), u32(0),
          u32(audioTimescale),
          u32(audioTotalTicks),
          u16(0x55c4),
          u16(0)
        );
        const audioHdlr = fullBox(
          'hdlr',
          0,
          0,
          u32(0),
          encAscii('soun'),
          new Uint8Array(12),
          encAscii('SoundHandler\0')
        );
        const audioStbl = box(
          'stbl',
          audioStsd,
          buildStts(audioDurations),
          buildStscSingle(),
          buildStsz(audioSizes),
          buildStco(audioOffsets)
        );
        tracks.push(
          box(
            'trak',
            audioTkhd,
            box(
              'mdia',
              audioMdhd,
              audioHdlr,
              box('minf', fullBox('smhd', 0, 0, new Uint8Array(4)), dinf, audioStbl)
            )
          )
        );
      }

      return box('moov', mvhd, ...tracks);
    }

    // Two-pass fast-start offset calculation (moov before mdat)
    const zeroVideoOffsets = new Array(videoSamples.length).fill(0);
    const zeroAudioOffsets = new Array(audioSamples.length).fill(0);
    const draftMoov = buildMoov(zeroVideoOffsets, zeroAudioOffsets);

    let mdatPayloadSize = 0;
    for (const s of videoSamples) mdatPayloadSize += s.data.byteLength;
    for (const s of audioSamples) mdatPayloadSize += s.data.byteLength;
    const mdatHeaderSize = 8;

    let cursor = ftyp.byteLength + draftMoov.byteLength + mdatHeaderSize;
    const realVideoOffsets = [];
    for (const s of videoSamples) {
      realVideoOffsets.push(cursor);
      cursor += s.data.byteLength;
    }
    const realAudioOffsets = [];
    for (const s of audioSamples) {
      realAudioOffsets.push(cursor);
      cursor += s.data.byteLength;
    }

    const finalMoov = buildMoov(realVideoOffsets, realAudioOffsets);
    // If co64 switched size, recompute once cleanly
    if (finalMoov.byteLength !== draftMoov.byteLength) {
      const delta = finalMoov.byteLength - draftMoov.byteLength;
      for (let i = 0; i < realVideoOffsets.length; i++) realVideoOffsets[i] += delta;
      for (let i = 0; i < realAudioOffsets.length; i++) realAudioOffsets[i] += delta;
    }
    const moov = finalMoov.byteLength === draftMoov.byteLength
      ? finalMoov
      : buildMoov(realVideoOffsets, realAudioOffsets);

    const mdatHeader = concatBytes([u32(mdatHeaderSize + mdatPayloadSize), encAscii('mdat')]);
    const parts = [
      ftyp,
      moov,
      mdatHeader,
      ...videoSamples.map((s) => s.data),
      ...audioSamples.map((s) => s.data),
    ];
    return new Blob(parts, { type: 'video/mp4' });
  }

  // --- EBML WebM Muxer (VP9 / VP8 + optional Opus) ---
  function ebmlVint(value) {
    let width = 1;
    while (width < 8 && value >= (2 ** (7 * width) - 1)) width++;
    const out = new Uint8Array(width);
    let v = value;
    for (let i = width - 1; i >= 0; i--) {
      out[i] = v & 0xff;
      v = Math.floor(v / 256);
    }
    out[0] |= 1 << (8 - width);
    return out;
  }

  function ebmlId(id) {
    if (id < 0x100) return new Uint8Array([id]);
    if (id < 0x10000) return new Uint8Array([(id >>> 8) & 0xff, id & 0xff]);
    if (id < 0x1000000) return new Uint8Array([(id >>> 16) & 0xff, (id >>> 8) & 0xff, id & 0xff]);
    return u32(id);
  }

  function ebmlEl(id, data) {
    const payload = data instanceof Uint8Array ? data : concatBytes(data);
    return concatBytes([ebmlId(id), ebmlVint(payload.byteLength), payload]);
  }

  function ebmlUint(id, value) {
    const bytes = [];
    let v = Math.max(0, Math.floor(value));
    do {
      bytes.unshift(v & 0xff);
      v = Math.floor(v / 256);
    } while (v > 0);
    return ebmlEl(id, new Uint8Array(bytes));
  }

  function ebmlFloat64(id, value) {
    const buf = new Uint8Array(8);
    new DataView(buf.buffer).setFloat64(0, value);
    return ebmlEl(id, buf);
  }

  function ebmlStr(id, str) {
    return ebmlEl(id, encAscii(str));
  }

  function buildOpusHead(channels, sampleRate = 48000) {
    const buf = new Uint8Array(19);
    const dv = new DataView(buf.buffer);
    buf.set(encAscii('OpusHead'), 0);
    buf[8] = 1; // version
    buf[9] = channels;
    dv.setUint16(10, 312, true); // pre-skip
    dv.setUint32(12, sampleRate, true);
    dv.setInt16(16, 0, true); // output gain
    buf[18] = 0; // mapping family
    return buf;
  }

  function muxWebm({ width, height, fps = 30, videoCodecId = 'V_VP9', videoSamples, audioSamples = [], audioConfig = null }) {
    if (!videoSamples.length) throw Error('인코딩된 영상 프레임이 없습니다');

    const lastVideo = videoSamples[videoSamples.length - 1];
    const durationMs = Math.max(
      1,
      (lastVideo.timestamp + (lastVideo.duration || Math.round(1e6 / fps))) / 1000
    );

    const ebmlHeader = ebmlEl(0x1a45dfa3, [
      ebmlUint(0x4286, 1),
      ebmlUint(0x42f7, 1),
      ebmlUint(0x42f2, 4),
      ebmlUint(0x42f3, 8),
      ebmlStr(0x4282, 'webm'),
      ebmlUint(0x4287, 4),
      ebmlUint(0x4285, 2),
    ]);

    const info = ebmlEl(0x1549a966, [
      ebmlUint(0x2ad7b1, 1000000), // 1ms timecode scale
      ebmlStr(0x4d80, 'FRAME'),
      ebmlStr(0x5741, 'FRAME'),
      ebmlFloat64(0x4489, durationMs),
    ]);

    const trackEntries = [
      ebmlEl(0xae, [
        ebmlUint(0xd7, 1),
        ebmlUint(0x73c5, 1),
        ebmlUint(0x83, 1), // video
        ebmlStr(0x86, videoCodecId),
        ebmlEl(0xe0, [ebmlUint(0xb0, width), ebmlUint(0xba, height)]),
      ]),
    ];

    const hasAudio = audioSamples.length > 0 && audioConfig;
    if (hasAudio) {
      const opusHead =
        audioConfig.description && audioConfig.description.byteLength >= 19
          ? new Uint8Array(audioConfig.description)
          : buildOpusHead(audioConfig.channels, audioConfig.sampleRate);
      trackEntries.push(
        ebmlEl(0xae, [
          ebmlUint(0xd7, 2),
          ebmlUint(0x73c5, 2),
          ebmlUint(0x83, 2), // audio
          ebmlStr(0x86, 'A_OPUS'),
          ebmlEl(0x63a2, opusHead),
          ebmlEl(0xe1, [
            ebmlFloat64(0xb5, audioConfig.sampleRate),
            ebmlUint(0x9f, audioConfig.channels),
          ]),
        ])
      );
    }

    const tracks = ebmlEl(0x1654ae6b, trackEntries);

    // Interleave video & audio blocks sorted by timestamp
    const all = [
      ...videoSamples.map((s) => ({ track: 1, ms: Math.round(s.timestamp / 1000), isKey: s.isKey, data: s.data })),
      ...(hasAudio
        ? audioSamples.map((s) => ({ track: 2, ms: Math.round(s.timestamp / 1000), isKey: true, data: s.data }))
        : []),
    ].sort((a, b) => a.ms - b.ms || a.track - b.track);

    const clusters = [];
    let clusterTime = 0;
    let blocks = [];

    const flushCluster = () => {
      if (!blocks.length) return;
      clusters.push(ebmlEl(0x1f43b675, [ebmlUint(0xe7, clusterTime), ...blocks]));
      blocks = [];
    };

    for (const item of all) {
      const rel = item.ms - clusterTime;
      if (blocks.length && ((item.track === 1 && item.isKey && rel >= 1000) || rel > 30000 || rel < -30000)) {
        flushCluster();
        clusterTime = Math.max(0, item.ms);
      } else if (!blocks.length) {
        clusterTime = Math.max(0, item.ms);
      }
      const dt = Math.max(-32768, Math.min(32767, item.ms - clusterTime));
      const hdr = new Uint8Array(4);
      hdr[0] = 0x80 | item.track;
      hdr[1] = (dt >> 8) & 0xff;
      hdr[2] = dt & 0xff;
      hdr[3] = item.isKey ? 0x80 : 0x00;
      blocks.push(ebmlEl(0xa3, concatBytes([hdr, item.data])));
    }
    flushCluster();

    const segment = ebmlEl(0x18538067, [info, tracks, ...clusters]);
    return new Blob([ebmlHeader, segment], { type: 'video/webm' });
  }

  root.FrameMuxer = { muxMp4, muxWebm };
})(typeof window === 'undefined' ? globalThis : window);
