/* tslint:disable */
/* eslint-disable */
export function ghostnet_version(): string;
/**
 * SIMD / Scalar accelerated GEMM: C[seq][out] += A[seq][in] * W[out][in]
 */
export function batch_linear_into(
  output: Float32Array,
  input: Float32Array,
  weight: Float32Array,
  bias: Float32Array | null | undefined,
  seq_len: number,
  in_dim: number,
  out_dim: number
): void;
export function is_valid_explicit_code(candidate: string, context: string): boolean;
export function is_subject_domain_token(code: string, subject: string): boolean;
export function extract_explicit_verification_code(body: string): string | undefined;
export function check_anti_patterns_fast(candidate: string, context: string): AntiPatternMatch;
export function analyze_activation_url_fast(url: string): UrlVerificationResult;
export function extract_code_from_url_fast(url: string): string | undefined;
export function dequantize_int8_matrix_fast(
  q_weights: Int8Array,
  scales: Float32Array,
  rows: number,
  cols: number,
  out: Float32Array
): void;
export function decode_float32_bytes_into(raw_bytes: Uint8Array, out: Float32Array): void;
export function classify_http_network_response_fast(
  status_code: number,
  error_message: string
): NetworkResponseClassification;
export function validate_inbox_payload_shape_fast(json_text: string): boolean;
export function classify_field_features_fast(
  _tag: string,
  input_type: string,
  name: string,
  id: string,
  placeholder: string,
  aria_label: string,
  label_text: string,
  max_length: number
): FieldClassificationResult;
export function score_candidates_and_aggregate(
  refined_latents: Float32Array,
  k: number,
  d_pointer: number,
  score_weights: Float32Array,
  score_bias: Float32Array | null | undefined,
  null_latent: Float32Array,
  null_score_weights: Float32Array,
  null_score_bias: Float32Array | null | undefined,
  temperature: number,
  probs_out: Float32Array,
  win_latent_out: Float32Array
): number;
export function assemble_action_feature_vector(
  z_doc: Float32Array,
  z_otp_win: Float32Array,
  z_link_win: Float32Array,
  otp_geom: Float32Array | null | undefined,
  link_geom: Float32Array | null | undefined,
  scalar_features: Float32Array,
  out: Float32Array
): void;
export function rms_norm_residual_into(
  res_a: Float32Array,
  res_a_off: number,
  res_b: Float32Array,
  res_b_off: number,
  gamma: Float32Array,
  out: Float32Array,
  out_off: number,
  dim: number
): void;
export function softmax_in_place(arr: Float32Array, len: number, temperature: number): void;
/**
 * Bi-directional multi-scale depthwise convolution (k=3 and dilated k=5)
 */
export function depthwise_conv_into(
  e: Float32Array,
  dw_k3: Float32Array,
  dw_k5_dil2: Float32Array,
  out: Float32Array,
  seq_len: number
): void;
/**
 * Pointwise Gated Linear Unit (GLU) + Residual RMSNorm
 */
export function pointwise_glu_residual_norm(
  e: Float32Array,
  glu_raw: Float32Array,
  norm1_gamma: Float32Array,
  x1_out: Float32Array,
  seq_len: number
): void;
/**
 * 4-Head Self-Attention with relative position bias
 */
export function multi_head_attention_into(
  qkv: Float32Array,
  rel_pos_bias: Float32Array,
  attn_out: Float32Array,
  seq_len: number
): void;
export function pool_directional_windows(
  h: Float32Array,
  seq_len: number,
  positions: Uint32Array,
  h_span_out: Float32Array,
  h_left_out: Float32Array,
  h_right_out: Float32Array
): void;
export function cross_attend_context(
  q: Float32Array,
  h: Float32Array,
  seq_len: number,
  out_ctx: Float32Array,
  attn_scratch: Float32Array
): void;
/**
 * Set Interaction between rival candidate latents:
 * rival_buf = max_{j != i} (latent_j), diff = latent_i - rival_buf
 */
export function candidate_set_interaction(
  latents: Float32Array,
  k: number,
  d_pointer: number,
  weights: Float32Array,
  bias: Float32Array | null | undefined,
  out_refined: Float32Array
): void;
export function calculate_password_strength_fast(password: string): PasswordStrengthResult;
export function generate_human_like_username(seed: number): string;
export function fnv1a_hash(s: string, seed?: number | null): number;
export function shannon_entropy(s: string): number;
export function char_3gram_buckets(tok: string): Uint16Array;
export function extract_code_morph_char_ids(code: string): Uint16Array;
export enum CircuitState {
  Closed = 0,
  Open = 1,
  HalfOpen = 2,
}
export class AdaptivePollingCore {
  free(): void;
  current_state(): CircuitState;
  allows_request(now: number): boolean;
  record_failure(is_auth_error: boolean, now: number): number;
  record_request(now: number): void;
  record_success(): void;
  is_rate_limited(now: number, window_ms: number, max_per_window: number): boolean;
  constructor();
  reset(): void;
  failures(): number;
}
export class AntiPatternMatch {
  private constructor();
  free(): void;
  is_rejected: boolean;
  penalty_points: number;
}
export class FieldClassificationResult {
  private constructor();
  free(): void;
  is_email: boolean;
  is_password: boolean;
  is_otp: boolean;
  is_username: boolean;
  is_hard_negative: boolean;
  confidence: number;
}
export class GhostNetWasmEngine {
  free(): void;
  /**
   * Runs Tower 3 (Cross-Modal Latent Action Reasoner).
   * meta: up to 28-element f32 slice (zero-padded if shorter).
   */
  score_action(meta: Float32Array, out_action_probs: Float32Array): void;
  encode_and_intent(
    vocab_ids: Uint16Array,
    char_ids: Uint16Array,
    zone_ids: Uint8Array,
    seq_len: number,
    out_intent_probs: Float32Array
  ): void;
  /**
   * Runs Tower 2A (OTP Pointer).
   * pos_flat: packed positions, pos_offsets: length k+1 slice of start offsets into pos_flat.
   * morph_ids: k * 4 u16s, geoms: k * 20 f32s.
   * Writes k+1 probabilities into out_probs.
   */
  score_otp_candidates(
    k: number,
    pos_flat: Uint16Array,
    pos_offsets: Uint16Array,
    morph_ids: Uint16Array,
    geoms: Float32Array,
    out_probs: Float32Array
  ): void;
  /**
   * Runs Tower 2B (Link Pointer).
   * url_toks_flat: packed (vocabId, c0, c1, c2) quadruples, url_tok_offsets: length m+1 slice (in quadruples).
   * geoms: m * 16 f32s.
   */
  score_link_candidates(
    m: number,
    pos_flat: Uint16Array,
    pos_offsets: Uint16Array,
    url_toks_flat: Uint16Array,
    url_tok_offsets: Uint16Array,
    geoms: Float32Array,
    out_probs: Float32Array
  ): void;
  constructor(
    temp_intent: number,
    temp_otp: number,
    temp_link: number,
    temp_action: number,
    token_emb: Float32Array,
    zone_emb: Float32Array,
    code_char_emb: Float32Array,
    dw_k3: Float32Array,
    dw_k5_dil2: Float32Array,
    pw_glu_w: Float32Array,
    pw_glu_b: Float32Array,
    norm1_gamma: Float32Array,
    qkv_proj_w: Float32Array,
    qkv_proj_b: Float32Array,
    rel_pos_bias: Float32Array,
    out_proj_w: Float32Array,
    out_proj_b: Float32Array,
    norm2_gamma: Float32Array,
    ffn_w1_w: Float32Array,
    ffn_w1_b: Float32Array,
    ffn_w2_w: Float32Array,
    ffn_w2_b: Float32Array,
    norm3_gamma: Float32Array,
    pool_proj_w: Float32Array,
    pool_proj_b: Float32Array,
    intent_head_w: Float32Array,
    intent_head_b: Float32Array,
    otp_cq_w: Float32Array,
    otp_cq_b: Float32Array,
    otp_sp_w: Float32Array,
    otp_sp_b: Float32Array,
    otp_si_w: Float32Array,
    otp_si_b: Float32Array,
    otp_sh_w: Float32Array,
    otp_sh_b: Float32Array,
    otp_np_w: Float32Array,
    otp_np_b: Float32Array,
    otp_ns_w: Float32Array,
    otp_ns_b: Float32Array,
    link_cq_w: Float32Array,
    link_cq_b: Float32Array,
    link_sp_w: Float32Array,
    link_sp_b: Float32Array,
    link_si_w: Float32Array,
    link_si_b: Float32Array,
    link_sh_w: Float32Array,
    link_sh_b: Float32Array,
    link_np_w: Float32Array,
    link_np_b: Float32Array,
    link_ns_w: Float32Array,
    link_ns_b: Float32Array,
    action_w1_w: Float32Array,
    action_w1_b: Float32Array,
    action_w2_w: Float32Array,
    action_w2_b: Float32Array
  );
}
export class NetworkResponseClassification {
  private constructor();
  free(): void;
  is_retryable: boolean;
  is_auth_failure: boolean;
  is_rate_limited: boolean;
  is_not_found: boolean;
  should_failover: boolean;
}
export class PasswordStrengthResult {
  private constructor();
  free(): void;
  entropy: number;
  score: number;
  is_strong: boolean;
}
export class UrlVerificationResult {
  private constructor();
  free(): void;
  is_valid: boolean;
  is_secure_web: boolean;
  is_auth_link: boolean;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
  readonly memory: WebAssembly.Memory;
  readonly __wbg_adaptivepollingcore_free: (a: number, b: number) => void;
  readonly __wbg_antipatternmatch_free: (a: number, b: number) => void;
  readonly __wbg_fieldclassificationresult_free: (a: number, b: number) => void;
  readonly __wbg_get_antipatternmatch_is_rejected: (a: number) => number;
  readonly __wbg_get_antipatternmatch_penalty_points: (a: number) => number;
  readonly __wbg_get_fieldclassificationresult_confidence: (a: number) => number;
  readonly __wbg_get_fieldclassificationresult_is_hard_negative: (a: number) => number;
  readonly __wbg_get_fieldclassificationresult_is_otp: (a: number) => number;
  readonly __wbg_get_fieldclassificationresult_is_password: (a: number) => number;
  readonly __wbg_get_fieldclassificationresult_is_username: (a: number) => number;
  readonly __wbg_get_networkresponseclassification_is_auth_failure: (a: number) => number;
  readonly __wbg_get_networkresponseclassification_is_not_found: (a: number) => number;
  readonly __wbg_get_networkresponseclassification_is_rate_limited: (a: number) => number;
  readonly __wbg_get_networkresponseclassification_is_retryable: (a: number) => number;
  readonly __wbg_get_passwordstrengthresult_entropy: (a: number) => number;
  readonly __wbg_get_passwordstrengthresult_is_strong: (a: number) => number;
  readonly __wbg_get_passwordstrengthresult_score: (a: number) => number;
  readonly __wbg_ghostnetwasmengine_free: (a: number, b: number) => void;
  readonly __wbg_networkresponseclassification_free: (a: number, b: number) => void;
  readonly __wbg_passwordstrengthresult_free: (a: number, b: number) => void;
  readonly __wbg_set_antipatternmatch_is_rejected: (a: number, b: number) => void;
  readonly __wbg_set_antipatternmatch_penalty_points: (a: number, b: number) => void;
  readonly __wbg_set_fieldclassificationresult_confidence: (a: number, b: number) => void;
  readonly __wbg_set_fieldclassificationresult_is_hard_negative: (a: number, b: number) => void;
  readonly __wbg_set_fieldclassificationresult_is_otp: (a: number, b: number) => void;
  readonly __wbg_set_fieldclassificationresult_is_password: (a: number, b: number) => void;
  readonly __wbg_set_fieldclassificationresult_is_username: (a: number, b: number) => void;
  readonly __wbg_set_networkresponseclassification_is_auth_failure: (a: number, b: number) => void;
  readonly __wbg_set_networkresponseclassification_is_not_found: (a: number, b: number) => void;
  readonly __wbg_set_networkresponseclassification_is_rate_limited: (a: number, b: number) => void;
  readonly __wbg_set_networkresponseclassification_is_retryable: (a: number, b: number) => void;
  readonly __wbg_set_passwordstrengthresult_entropy: (a: number, b: number) => void;
  readonly __wbg_set_passwordstrengthresult_is_strong: (a: number, b: number) => void;
  readonly __wbg_set_passwordstrengthresult_score: (a: number, b: number) => void;
  readonly __wbg_urlverificationresult_free: (a: number, b: number) => void;
  readonly adaptivepollingcore_allows_request: (a: number, b: number) => number;
  readonly adaptivepollingcore_current_state: (a: number) => number;
  readonly adaptivepollingcore_failures: (a: number) => number;
  readonly adaptivepollingcore_is_rate_limited: (
    a: number,
    b: number,
    c: number,
    d: number
  ) => number;
  readonly adaptivepollingcore_new: () => number;
  readonly adaptivepollingcore_record_failure: (a: number, b: number, c: number) => number;
  readonly adaptivepollingcore_record_request: (a: number, b: number) => void;
  readonly adaptivepollingcore_record_success: (a: number) => void;
  readonly adaptivepollingcore_reset: (a: number) => void;
  readonly analyze_activation_url_fast: (a: number, b: number) => number;
  readonly assemble_action_feature_vector: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: number,
    j: number,
    k: number,
    l: number,
    m: number,
    n: number,
    o: number
  ) => void;
  readonly batch_linear_into: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: number,
    j: number,
    k: number,
    l: number
  ) => void;
  readonly calculate_password_strength_fast: (a: number, b: number) => number;
  readonly candidate_set_interaction: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: number,
    j: number,
    k: number
  ) => void;
  readonly char_3gram_buckets: (a: number, b: number, c: number) => void;
  readonly check_anti_patterns_fast: (a: number, b: number, c: number, d: number) => number;
  readonly classify_field_features_fast: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: number,
    j: number,
    k: number,
    l: number,
    m: number,
    n: number,
    o: number
  ) => number;
  readonly classify_http_network_response_fast: (a: number, b: number, c: number) => number;
  readonly cross_attend_context: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: number,
    j: number,
    k: number
  ) => void;
  readonly decode_float32_bytes_into: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number
  ) => void;
  readonly depthwise_conv_into: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: number,
    j: number
  ) => void;
  readonly dequantize_int8_matrix_fast: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: number
  ) => void;
  readonly extract_code_from_url_fast: (a: number, b: number, c: number) => void;
  readonly extract_code_morph_char_ids: (a: number, b: number, c: number) => void;
  readonly extract_explicit_verification_code: (a: number, b: number, c: number) => void;
  readonly fnv1a_hash: (a: number, b: number, c: number) => number;
  readonly generate_human_like_username: (a: number, b: number) => void;
  readonly ghostnet_version: (a: number) => void;
  readonly ghostnetwasmengine_encode_and_intent: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: number,
    j: number,
    k: number
  ) => void;
  readonly ghostnetwasmengine_new: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: number,
    j: number,
    k: number,
    l: number,
    m: number,
    n: number,
    o: number,
    p: number,
    q: number,
    r: number,
    s: number,
    t: number,
    u: number,
    v: number,
    w: number,
    x: number,
    y: number,
    z: number,
    a1: number,
    b1: number,
    c1: number,
    d1: number,
    e1: number,
    f1: number,
    g1: number,
    h1: number,
    i1: number,
    j1: number,
    k1: number,
    l1: number,
    m1: number,
    n1: number,
    o1: number,
    p1: number,
    q1: number,
    r1: number,
    s1: number,
    t1: number,
    u1: number,
    v1: number,
    w1: number,
    x1: number,
    y1: number,
    z1: number,
    a2: number,
    b2: number,
    c2: number,
    d2: number,
    e2: number,
    f2: number,
    g2: number,
    h2: number,
    i2: number,
    j2: number,
    k2: number,
    l2: number,
    m2: number,
    n2: number,
    o2: number,
    p2: number,
    q2: number,
    r2: number,
    s2: number,
    t2: number,
    u2: number,
    v2: number,
    w2: number,
    x2: number,
    y2: number,
    z2: number,
    a3: number,
    b3: number,
    c3: number,
    d3: number,
    e3: number,
    f3: number,
    g3: number,
    h3: number,
    i3: number,
    j3: number,
    k3: number,
    l3: number,
    m3: number,
    n3: number,
    o3: number,
    p3: number,
    q3: number,
    r3: number,
    s3: number,
    t3: number,
    u3: number,
    v3: number,
    w3: number,
    x3: number,
    y3: number,
    z3: number,
    a4: number,
    b4: number
  ) => number;
  readonly ghostnetwasmengine_score_action: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number
  ) => void;
  readonly ghostnetwasmengine_score_link_candidates: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: number,
    j: number,
    k: number,
    l: number,
    m: number,
    n: number,
    o: number
  ) => void;
  readonly ghostnetwasmengine_score_otp_candidates: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: number,
    j: number,
    k: number,
    l: number,
    m: number
  ) => void;
  readonly is_subject_domain_token: (a: number, b: number, c: number, d: number) => number;
  readonly is_valid_explicit_code: (a: number, b: number, c: number, d: number) => number;
  readonly multi_head_attention_into: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number
  ) => void;
  readonly pointwise_glu_residual_norm: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: number,
    j: number
  ) => void;
  readonly pool_directional_windows: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: number,
    j: number,
    k: number,
    l: number,
    m: number,
    n: number
  ) => void;
  readonly rms_norm_residual_into: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: number,
    j: number,
    k: number,
    l: number,
    m: number
  ) => void;
  readonly score_candidates_and_aggregate: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
    g: number,
    h: number,
    i: number,
    j: number,
    k: number,
    l: number,
    m: number,
    n: number,
    o: number,
    p: number,
    q: number,
    r: number,
    s: number,
    t: number,
    u: number
  ) => number;
  readonly shannon_entropy: (a: number, b: number) => number;
  readonly softmax_in_place: (a: number, b: number, c: number, d: number, e: number) => void;
  readonly validate_inbox_payload_shape_fast: (a: number, b: number) => number;
  readonly __wbg_set_fieldclassificationresult_is_email: (a: number, b: number) => void;
  readonly __wbg_set_networkresponseclassification_should_failover: (a: number, b: number) => void;
  readonly __wbg_set_urlverificationresult_is_auth_link: (a: number, b: number) => void;
  readonly __wbg_set_urlverificationresult_is_secure_web: (a: number, b: number) => void;
  readonly __wbg_set_urlverificationresult_is_valid: (a: number, b: number) => void;
  readonly __wbg_get_fieldclassificationresult_is_email: (a: number) => number;
  readonly __wbg_get_networkresponseclassification_should_failover: (a: number) => number;
  readonly __wbg_get_urlverificationresult_is_auth_link: (a: number) => number;
  readonly __wbg_get_urlverificationresult_is_secure_web: (a: number) => number;
  readonly __wbg_get_urlverificationresult_is_valid: (a: number) => number;
  readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
  readonly __wbindgen_export_0: (a: number, b: number, c: number) => void;
  readonly __wbindgen_export_1: (a: number, b: number) => number;
  readonly __wbindgen_export_2: (a: number, b: number, c: number, d: number) => number;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;
/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init(
  module_or_path?:
    | { module_or_path: InitInput | Promise<InitInput> }
    | InitInput
    | Promise<InitInput>
): Promise<InitOutput>;
