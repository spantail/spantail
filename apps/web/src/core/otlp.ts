/**
 * Decoding of OTLP/HTTP export requests (logs and metrics) into a small,
 * format-independent model. Both encodings the OTLP/HTTP spec defines are
 * read: JSON (`application/json`) and binary protobuf
 * (`application/x-protobuf`).
 *
 * Only what the agent mappings read is decoded: resource attributes, log
 * records (time, event name, body text, attributes), and the number data
 * points of sum and gauge metrics. Attribute values are reduced to scalars;
 * arrays, key-value lists, and bytes are skipped. The decoded model is
 * transient — an agent mapping picks the few attributes it knows from it and
 * nothing else is stored (docs/data-model.md, OTel GenAI mapping).
 *
 * The payload is untrusted input (docs/security.md §1): malformed input
 * throws {@link OtlpDecodeError}, and the request body cap bounds the work.
 */

export type OtlpAttributeValue = string | number | boolean;
export type OtlpAttributes = Map<string, OtlpAttributeValue>;

export interface OtlpLogRecord {
	/** Nanoseconds since the Unix epoch, as a decimal string (0 when unset). */
	timeUnixNano: string;
	/** `LogRecord.event_name`, when the exporter sets it. */
	eventName: string | null;
	/** The body, when it is a string value. */
	body: string | null;
	attributes: OtlpAttributes;
}

export interface OtlpResourceLogs {
	resource: OtlpAttributes;
	records: OtlpLogRecord[];
}

export interface OtlpNumberDataPoint {
	/** Nanoseconds since the Unix epoch, as decimal strings. */
	startTimeUnixNano: string;
	timeUnixNano: string;
	value: number;
	attributes: OtlpAttributes;
}

export interface OtlpMetric {
	name: string;
	/**
	 * A sum's aggregation temporality; null for a gauge or when unspecified.
	 * A delta point covers only its interval, a cumulative one everything since
	 * its start, so the two cannot be added the same way.
	 */
	temporality: OtlpTemporality | null;
	points: OtlpNumberDataPoint[];
}

export type OtlpTemporality = "delta" | "cumulative";

// AggregationTemporality: 1 DELTA, 2 CUMULATIVE.
function temporality(value: unknown): OtlpTemporality | null {
	if (value === 1 || value === "AGGREGATION_TEMPORALITY_DELTA") return "delta";
	if (value === 2 || value === "AGGREGATION_TEMPORALITY_CUMULATIVE") {
		return "cumulative";
	}
	return null;
}

export interface OtlpResourceMetrics {
	resource: OtlpAttributes;
	metrics: OtlpMetric[];
}

export class OtlpDecodeError extends Error {}

/** Nanosecond string → epoch milliseconds (truncated). NaN when malformed. */
export function otlpNanosToMillis(nanos: string): number {
	if (!/^\d{1,20}$/.test(nanos)) return Number.NaN;
	return Number(BigInt(nanos) / 1_000_000n);
}

// ---------------------------------------------------------------------------
// JSON encoding (OTLP/HTTP JSON: lowerCamelCase fields, 64-bit integers as
// decimal strings or numbers).

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);
const asArray = (value: unknown): unknown[] =>
	Array.isArray(value) ? value : [];

function jsonNanos(value: unknown): string {
	if (typeof value === "string" && /^\d{1,20}$/.test(value)) return value;
	if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
		return String(value);
	}
	return "0";
}

function jsonAnyValue(value: unknown): OtlpAttributeValue | null {
	if (!isObject(value)) return null;
	if (typeof value.stringValue === "string") return value.stringValue;
	if (typeof value.boolValue === "boolean") return value.boolValue;
	if (typeof value.doubleValue === "number") return value.doubleValue;
	if (typeof value.intValue === "number") return value.intValue;
	if (typeof value.intValue === "string" && /^-?\d+$/.test(value.intValue)) {
		return Number(value.intValue);
	}
	return null;
}

function jsonAttributes(value: unknown): OtlpAttributes {
	const attributes: OtlpAttributes = new Map();
	for (const kv of asArray(value)) {
		if (!isObject(kv) || typeof kv.key !== "string") continue;
		const v = jsonAnyValue(kv.value);
		if (v !== null) attributes.set(kv.key, v);
	}
	return attributes;
}

function parseJson(body: Uint8Array): Record<string, unknown> {
	let parsed: unknown;
	try {
		parsed = JSON.parse(new TextDecoder().decode(body));
	} catch {
		throw new OtlpDecodeError("Invalid JSON");
	}
	if (!isObject(parsed)) throw new OtlpDecodeError("Invalid OTLP request");
	return parsed;
}

export function decodeOtlpLogsJson(body: Uint8Array): OtlpResourceLogs[] {
	return asArray(parseJson(body).resourceLogs)
		.filter(isObject)
		.map((rl) => ({
			resource: jsonAttributes(
				isObject(rl.resource) ? rl.resource.attributes : undefined,
			),
			records: asArray(rl.scopeLogs)
				.filter(isObject)
				.flatMap((sl) => asArray(sl.logRecords).filter(isObject))
				.map((lr) => {
					const body = jsonAnyValue(lr.body);
					return {
						timeUnixNano: jsonNanos(lr.timeUnixNano),
						eventName:
							typeof lr.eventName === "string" && lr.eventName
								? lr.eventName
								: null,
						body: typeof body === "string" ? body : null,
						attributes: jsonAttributes(lr.attributes),
					};
				}),
		}));
}

function jsonPoints(value: unknown): OtlpNumberDataPoint[] {
	if (!isObject(value)) return [];
	return asArray(value.dataPoints)
		.filter(isObject)
		.flatMap((dp) => {
			const v =
				typeof dp.asDouble === "number"
					? dp.asDouble
					: typeof dp.asInt === "number"
						? dp.asInt
						: typeof dp.asInt === "string" && /^-?\d+$/.test(dp.asInt)
							? Number(dp.asInt)
							: null;
			if (v === null) return [];
			return [
				{
					startTimeUnixNano: jsonNanos(dp.startTimeUnixNano),
					timeUnixNano: jsonNanos(dp.timeUnixNano),
					value: v,
					attributes: jsonAttributes(dp.attributes),
				},
			];
		});
}

export function decodeOtlpMetricsJson(body: Uint8Array): OtlpResourceMetrics[] {
	return asArray(parseJson(body).resourceMetrics)
		.filter(isObject)
		.map((rm) => ({
			resource: jsonAttributes(
				isObject(rm.resource) ? rm.resource.attributes : undefined,
			),
			metrics: asArray(rm.scopeMetrics)
				.filter(isObject)
				.flatMap((sm) => asArray(sm.metrics).filter(isObject))
				.filter((m) => typeof m.name === "string")
				.map((m) => ({
					name: m.name as string,
					temporality: isObject(m.sum)
						? temporality(m.sum.aggregationTemporality)
						: null,
					points: [...jsonPoints(m.sum), ...jsonPoints(m.gauge)],
				})),
		}));
}

// ---------------------------------------------------------------------------
// Protobuf encoding. A minimal wire-format reader over the fields of
// opentelemetry-proto (collector/logs/v1, collector/metrics/v1) used above.

const WIRE_VARINT = 0;
const WIRE_I64 = 1;
const WIRE_LEN = 2;
const WIRE_I32 = 5;

type Field =
	| { no: number; wire: typeof WIRE_VARINT; value: bigint }
	| { no: number; wire: typeof WIRE_I64; value: DataView }
	| { no: number; wire: typeof WIRE_LEN; value: Uint8Array }
	| { no: number; wire: typeof WIRE_I32; value: DataView };

function* fields(buf: Uint8Array): Generator<Field> {
	let pos = 0;
	const varint = (): bigint => {
		let result = 0n;
		let shift = 0n;
		for (;;) {
			if (pos >= buf.length || shift > 63n) {
				throw new OtlpDecodeError("Invalid protobuf");
			}
			const byte = buf[pos++] as number;
			result |= BigInt(byte & 0x7f) << shift;
			if (byte < 0x80) return result;
			shift += 7n;
		}
	};
	const take = (n: number): Uint8Array => {
		if (n < 0 || pos + n > buf.length) {
			throw new OtlpDecodeError("Invalid protobuf");
		}
		const slice = buf.subarray(pos, pos + n);
		pos += n;
		return slice;
	};
	const view = (bytes: Uint8Array) =>
		new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	while (pos < buf.length) {
		const key = varint();
		const no = Number(key >> 3n);
		const wire = Number(key & 7n);
		if (wire === WIRE_VARINT) yield { no, wire, value: varint() };
		else if (wire === WIRE_I64) yield { no, wire, value: view(take(8)) };
		else if (wire === WIRE_LEN) {
			yield { no, wire, value: take(Number(varint())) };
		} else if (wire === WIRE_I32) yield { no, wire, value: view(take(4)) };
		else throw new OtlpDecodeError("Invalid protobuf");
	}
}

const utf8 = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const fixed64 = (v: DataView) => v.getBigUint64(0, true).toString();

// AnyValue: 1 string, 2 bool, 3 int64, 4 double (5 array, 6 kvlist, 7 bytes
// are not scalars and are skipped).
function protoAnyValue(buf: Uint8Array): OtlpAttributeValue | null {
	let value: OtlpAttributeValue | null = null;
	for (const f of fields(buf)) {
		if (f.no === 1 && f.wire === WIRE_LEN) value = utf8(f.value);
		else if (f.no === 2 && f.wire === WIRE_VARINT) value = f.value !== 0n;
		else if (f.no === 3 && f.wire === WIRE_VARINT) {
			value = Number(BigInt.asIntN(64, f.value));
		} else if (f.no === 4 && f.wire === WIRE_I64) {
			value = f.value.getFloat64(0, true);
		}
	}
	return value;
}

// KeyValue: 1 key, 2 value.
function protoKeyValue(buf: Uint8Array, into: OtlpAttributes): void {
	let key: string | null = null;
	let value: OtlpAttributeValue | null = null;
	for (const f of fields(buf)) {
		if (f.no === 1 && f.wire === WIRE_LEN) key = utf8(f.value);
		else if (f.no === 2 && f.wire === WIRE_LEN) value = protoAnyValue(f.value);
	}
	if (key !== null && value !== null) into.set(key, value);
}

// Resource: 1 attributes.
function protoResource(buf: Uint8Array): OtlpAttributes {
	const attributes: OtlpAttributes = new Map();
	for (const f of fields(buf)) {
		if (f.no === 1 && f.wire === WIRE_LEN) protoKeyValue(f.value, attributes);
	}
	return attributes;
}

// LogRecord: 1 time_unix_nano, 5 body, 6 attributes, 12 event_name.
function protoLogRecord(buf: Uint8Array): OtlpLogRecord {
	const record: OtlpLogRecord = {
		timeUnixNano: "0",
		eventName: null,
		body: null,
		attributes: new Map(),
	};
	for (const f of fields(buf)) {
		if (f.no === 1 && f.wire === WIRE_I64)
			record.timeUnixNano = fixed64(f.value);
		else if (f.no === 5 && f.wire === WIRE_LEN) {
			const body = protoAnyValue(f.value);
			record.body = typeof body === "string" ? body : null;
		} else if (f.no === 6 && f.wire === WIRE_LEN) {
			protoKeyValue(f.value, record.attributes);
		} else if (f.no === 12 && f.wire === WIRE_LEN) {
			record.eventName = utf8(f.value) || null;
		}
	}
	return record;
}

// ExportLogsServiceRequest: 1 resource_logs. ResourceLogs: 1 resource,
// 2 scope_logs. ScopeLogs: 2 log_records.
export function decodeOtlpLogsProto(body: Uint8Array): OtlpResourceLogs[] {
	const out: OtlpResourceLogs[] = [];
	for (const rlField of fields(body)) {
		if (rlField.no !== 1 || rlField.wire !== WIRE_LEN) continue;
		const rl: OtlpResourceLogs = { resource: new Map(), records: [] };
		for (const f of fields(rlField.value)) {
			if (f.no === 1 && f.wire === WIRE_LEN)
				rl.resource = protoResource(f.value);
			else if (f.no === 2 && f.wire === WIRE_LEN) {
				for (const sf of fields(f.value)) {
					if (sf.no === 2 && sf.wire === WIRE_LEN) {
						rl.records.push(protoLogRecord(sf.value));
					}
				}
			}
		}
		out.push(rl);
	}
	return out;
}

// NumberDataPoint: 2 start_time_unix_nano, 3 time_unix_nano, 4 as_double,
// 6 as_int (sfixed64), 7 attributes.
function protoNumberDataPoint(buf: Uint8Array): OtlpNumberDataPoint | null {
	const point: OtlpNumberDataPoint = {
		startTimeUnixNano: "0",
		timeUnixNano: "0",
		value: Number.NaN,
		attributes: new Map(),
	};
	for (const f of fields(buf)) {
		if (f.no === 2 && f.wire === WIRE_I64) {
			point.startTimeUnixNano = fixed64(f.value);
		} else if (f.no === 3 && f.wire === WIRE_I64) {
			point.timeUnixNano = fixed64(f.value);
		} else if (f.no === 4 && f.wire === WIRE_I64) {
			point.value = f.value.getFloat64(0, true);
		} else if (f.no === 6 && f.wire === WIRE_I64) {
			point.value = Number(f.value.getBigInt64(0, true));
		} else if (f.no === 7 && f.wire === WIRE_LEN) {
			protoKeyValue(f.value, point.attributes);
		}
	}
	return Number.isNaN(point.value) ? null : point;
}

// Gauge and Sum: 1 data_points.
function protoPoints(buf: Uint8Array): OtlpNumberDataPoint[] {
	const points: OtlpNumberDataPoint[] = [];
	for (const f of fields(buf)) {
		if (f.no === 1 && f.wire === WIRE_LEN) {
			const point = protoNumberDataPoint(f.value);
			if (point) points.push(point);
		}
	}
	return points;
}

// Sum: 2 aggregation_temporality.
function protoTemporality(buf: Uint8Array): OtlpTemporality | null {
	let value: OtlpTemporality | null = null;
	for (const f of fields(buf)) {
		if (f.no === 2 && f.wire === WIRE_VARINT)
			value = temporality(Number(f.value));
	}
	return value;
}

// Metric: 1 name, 5 gauge, 7 sum.
function protoMetric(buf: Uint8Array): OtlpMetric | null {
	let name: string | null = null;
	let sumTemporality: OtlpTemporality | null = null;
	const points: OtlpNumberDataPoint[] = [];
	for (const f of fields(buf)) {
		if (f.no === 1 && f.wire === WIRE_LEN) name = utf8(f.value);
		else if ((f.no === 5 || f.no === 7) && f.wire === WIRE_LEN) {
			points.push(...protoPoints(f.value));
			if (f.no === 7) sumTemporality = protoTemporality(f.value);
		}
	}
	return name === null ? null : { name, temporality: sumTemporality, points };
}

// ExportMetricsServiceRequest: 1 resource_metrics. ResourceMetrics:
// 1 resource, 2 scope_metrics. ScopeMetrics: 2 metrics.
export function decodeOtlpMetricsProto(
	body: Uint8Array,
): OtlpResourceMetrics[] {
	const out: OtlpResourceMetrics[] = [];
	for (const rmField of fields(body)) {
		if (rmField.no !== 1 || rmField.wire !== WIRE_LEN) continue;
		const rm: OtlpResourceMetrics = { resource: new Map(), metrics: [] };
		for (const f of fields(rmField.value)) {
			if (f.no === 1 && f.wire === WIRE_LEN)
				rm.resource = protoResource(f.value);
			else if (f.no === 2 && f.wire === WIRE_LEN) {
				for (const sf of fields(f.value)) {
					if (sf.no === 2 && sf.wire === WIRE_LEN) {
						const metric = protoMetric(sf.value);
						if (metric) rm.metrics.push(metric);
					}
				}
			}
		}
		out.push(rm);
	}
	return out;
}
