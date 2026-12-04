import { describe, expect, it } from "vitest";

import {
	decodeOtlpLogsJson,
	decodeOtlpLogsProto,
	decodeOtlpMetricsJson,
	decodeOtlpMetricsProto,
	OtlpDecodeError,
	otlpNanosToMillis,
} from "./otlp";

// A minimal protobuf writer for building fixtures.
const enc = new TextEncoder();
function varint(n: bigint): number[] {
	const out: number[] = [];
	let v = n;
	while (v >= 0x80n) {
		out.push(Number((v & 0x7fn) | 0x80n));
		v >>= 7n;
	}
	out.push(Number(v));
	return out;
}
const tag = (no: number, wire: number) => varint(BigInt((no << 3) | wire));
const len = (no: number, bytes: number[] | Uint8Array) => [
	...tag(no, 2),
	...varint(BigInt(bytes.length)),
	...bytes,
];
const str = (no: number, s: string) => len(no, enc.encode(s));
const u64 = (no: number, v: bigint) => {
	const view = new DataView(new ArrayBuffer(8));
	view.setBigUint64(0, v, true);
	return [...tag(no, 1), ...new Uint8Array(view.buffer)];
};
const f64 = (no: number, v: number) => {
	const view = new DataView(new ArrayBuffer(8));
	view.setFloat64(0, v, true);
	return [...tag(no, 1), ...new Uint8Array(view.buffer)];
};
const anyString = (s: string) => str(1, s);
const anyInt = (n: number) => [...tag(3, 0), ...varint(BigInt(n))];
const kv = (key: string, value: number[]) => [...str(1, key), ...len(2, value)];

describe("protobuf", () => {
	it("decodes resource attributes and log records", () => {
		const record = [
			...u64(1, 1796352157349000000n),
			...len(5, anyString("claude_code.api_request")),
			...len(6, kv("session.id", anyString("s1"))),
			...len(6, kv("input_tokens", anyInt(42))),
			...len(6, kv("flag", [...tag(2, 0), 1])),
			// A kvlist attribute (not a scalar) is skipped.
			...len(6, kv("nested", len(6, []))),
			...str(12, "claude_code.api_request"),
		];
		const resourceLogs = [
			...len(1, len(1, kv("service.name", anyString("claude-code")))),
			...len(2, [...len(1, str(1, "scope")), ...len(2, record)]),
		];
		const [rl] = decodeOtlpLogsProto(new Uint8Array(len(1, resourceLogs)));
		expect(rl?.resource.get("service.name")).toBe("claude-code");
		expect(rl?.records).toEqual([
			{
				timeUnixNano: "1796352157349000000",
				eventName: "claude_code.api_request",
				body: "claude_code.api_request",
				attributes: new Map<string, unknown>([
					["session.id", "s1"],
					["input_tokens", 42],
					["flag", true],
				]),
			},
		]);
	});

	it("decodes sum data points", () => {
		const point = [
			...u64(2, 1796352286176000000n),
			...u64(3, 1796352286203000000n),
			...f64(4, 0.79),
			...len(7, kv("type", anyString("cli"))),
		];
		const metric = [
			...str(1, "claude_code.active_time.total"),
			...len(7, [...len(1, point), ...tag(2, 0), 1]),
		];
		const resourceMetrics = [...len(2, len(2, metric))];
		const [rm] = decodeOtlpMetricsProto(
			new Uint8Array(len(1, resourceMetrics)),
		);
		expect(rm?.metrics).toEqual([
			{
				name: "claude_code.active_time.total",
				temporality: "delta",
				points: [
					{
						startTimeUnixNano: "1796352286176000000",
						timeUnixNano: "1796352286203000000",
						value: 0.79,
						attributes: new Map([["type", "cli"]]),
					},
				],
			},
		]);
	});

	it("rejects truncated input", () => {
		expect(() =>
			decodeOtlpLogsProto(new Uint8Array([0x0a, 0x05, 0x01])),
		).toThrow(OtlpDecodeError);
	});
});

describe("JSON", () => {
	const json = (value: unknown) => enc.encode(JSON.stringify(value));

	it("decodes logs, reading 64-bit values given as strings", () => {
		const [rl] = decodeOtlpLogsJson(
			json({
				resourceLogs: [
					{
						resource: {
							attributes: [
								{ key: "service.name", value: { stringValue: "claude-code" } },
							],
						},
						scopeLogs: [
							{
								logRecords: [
									{
										timeUnixNano: "1796352157349000000",
										body: { stringValue: "claude_code.api_request" },
										attributes: [
											{ key: "input_tokens", value: { intValue: "7" } },
											{ key: "list", value: { arrayValue: { values: [] } } },
										],
									},
								],
							},
						],
					},
				],
			}),
		);
		expect(rl?.records[0]).toEqual({
			timeUnixNano: "1796352157349000000",
			eventName: null,
			body: "claude_code.api_request",
			attributes: new Map([["input_tokens", 7]]),
		});
	});

	it("decodes metrics", () => {
		const [rm] = decodeOtlpMetricsJson(
			json({
				resourceMetrics: [
					{
						scopeMetrics: [
							{
								metrics: [
									{
										name: "m",
										sum: {
											aggregationTemporality: 2,
											dataPoints: [
												{
													startTimeUnixNano: "1",
													timeUnixNano: "2",
													asInt: "3",
												},
											],
										},
									},
								],
							},
						],
					},
				],
			}),
		);
		expect(rm?.metrics[0]?.temporality).toBe("cumulative");
		expect(rm?.metrics[0]?.points[0]?.value).toBe(3);
	});

	it("rejects malformed JSON", () => {
		expect(() => decodeOtlpLogsJson(enc.encode("{"))).toThrow(OtlpDecodeError);
		expect(() => decodeOtlpLogsJson(enc.encode("[]"))).toThrow(OtlpDecodeError);
	});
});

it("converts nanoseconds to milliseconds", () => {
	expect(otlpNanosToMillis("1796352157349123456")).toBe(1796352157349);
	expect(otlpNanosToMillis("x")).toBeNaN();
});
