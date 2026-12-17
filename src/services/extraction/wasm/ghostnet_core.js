let wasm;

let cachedUint8ArrayMemory0 = null;

function getUint8ArrayMemory0() {
  if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
    cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
  }
  return cachedUint8ArrayMemory0;
}

function getArrayU8FromWasm0(ptr, len) {
  ptr = ptr >>> 0;
  return getUint8ArrayMemory0().subarray(ptr / 1, ptr / 1 + len);
}

const heap = new Array(128).fill(undefined);

heap.push(undefined, null, true, false);

function getObject(idx) {
  return heap[idx];
}

let heap_next = heap.length;

function dropObject(idx) {
  if (idx < 132) return;
  heap[idx] = heap_next;
  heap_next = idx;
}

function takeObject(idx) {
  const ret = getObject(idx);
  dropObject(idx);
  return ret;
}

const cachedTextDecoder =
  typeof TextDecoder !== 'undefined'
    ? new TextDecoder('utf-8', { ignoreBOM: true, fatal: true })
    : {
        decode: () => {
          throw Error('TextDecoder not available');
        },
      };

if (typeof TextDecoder !== 'undefined') {
  cachedTextDecoder.decode();
}

function getStringFromWasm0(ptr, len) {
  ptr = ptr >>> 0;
  return cachedTextDecoder.decode(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}

let cachedDataViewMemory0 = null;

function getDataViewMemory0() {
  if (
    cachedDataViewMemory0 === null ||
    cachedDataViewMemory0.buffer.detached === true ||
    (cachedDataViewMemory0.buffer.detached === undefined &&
      cachedDataViewMemory0.buffer !== wasm.memory.buffer)
  ) {
    cachedDataViewMemory0 = new DataView(wasm.memory.buffer);
  }
  return cachedDataViewMemory0;
}
/**
 * @returns {string}
 */
export function ghostnet_version() {
  let deferred1_0;
  let deferred1_1;
  try {
    const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
    wasm.ghostnet_version(retptr);
    var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
    var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
    deferred1_0 = r0;
    deferred1_1 = r1;
    return getStringFromWasm0(r0, r1);
  } finally {
    wasm.__wbindgen_add_to_stack_pointer(16);
    wasm.__wbindgen_export_0(deferred1_0, deferred1_1, 1);
  }
}

let cachedFloat32ArrayMemory0 = null;

function getFloat32ArrayMemory0() {
  if (cachedFloat32ArrayMemory0 === null || cachedFloat32ArrayMemory0.byteLength === 0) {
    cachedFloat32ArrayMemory0 = new Float32Array(wasm.memory.buffer);
  }
  return cachedFloat32ArrayMemory0;
}

let WASM_VECTOR_LEN = 0;

function passArrayF32ToWasm0(arg, malloc) {
  const ptr = malloc(arg.length * 4, 4) >>> 0;
  getFloat32ArrayMemory0().set(arg, ptr / 4);
  WASM_VECTOR_LEN = arg.length;
  return ptr;
}

function addHeapObject(obj) {
  if (heap_next === heap.length) heap.push(heap.length + 1);
  const idx = heap_next;
  heap_next = heap[idx];

  heap[idx] = obj;
  return idx;
}

function isLikeNone(x) {
  return x === undefined || x === null;
}
/**
 * SIMD / Scalar accelerated GEMM: C[seq][out] += A[seq][in] * W[out][in]
 * @param {Float32Array} output
 * @param {Float32Array} input
 * @param {Float32Array} weight
 * @param {Float32Array | null | undefined} bias
 * @param {number} seq_len
 * @param {number} in_dim
 * @param {number} out_dim
 */
export function batch_linear_into(output, input, weight, bias, seq_len, in_dim, out_dim) {
  var ptr0 = passArrayF32ToWasm0(output, wasm.__wbindgen_export_1);
  var len0 = WASM_VECTOR_LEN;
  const ptr1 = passArrayF32ToWasm0(input, wasm.__wbindgen_export_1);
  const len1 = WASM_VECTOR_LEN;
  const ptr2 = passArrayF32ToWasm0(weight, wasm.__wbindgen_export_1);
  const len2 = WASM_VECTOR_LEN;
  var ptr3 = isLikeNone(bias) ? 0 : passArrayF32ToWasm0(bias, wasm.__wbindgen_export_1);
  var len3 = WASM_VECTOR_LEN;
  wasm.batch_linear_into(
    ptr0,
    len0,
    addHeapObject(output),
    ptr1,
    len1,
    ptr2,
    len2,
    ptr3,
    len3,
    seq_len,
    in_dim,
    out_dim
  );
}

const cachedTextEncoder =
  typeof TextEncoder !== 'undefined'
    ? new TextEncoder('utf-8')
    : {
        encode: () => {
          throw Error('TextEncoder not available');
        },
      };

const encodeString =
  typeof cachedTextEncoder.encodeInto === 'function'
    ? function (arg, view) {
        return cachedTextEncoder.encodeInto(arg, view);
      }
    : function (arg, view) {
        const buf = cachedTextEncoder.encode(arg);
        view.set(buf);
        return {
          read: arg.length,
          written: buf.length,
        };
      };

function passStringToWasm0(arg, malloc, realloc) {
  if (realloc === undefined) {
    const buf = cachedTextEncoder.encode(arg);
    const ptr = malloc(buf.length, 1) >>> 0;
    getUint8ArrayMemory0()
      .subarray(ptr, ptr + buf.length)
      .set(buf);
    WASM_VECTOR_LEN = buf.length;
    return ptr;
  }

  let len = arg.length;
  let ptr = malloc(len, 1) >>> 0;

  const mem = getUint8ArrayMemory0();

  let offset = 0;

  for (; offset < len; offset++) {
    const code = arg.charCodeAt(offset);
    if (code > 0x7f) break;
    mem[ptr + offset] = code;
  }

  if (offset !== len) {
    if (offset !== 0) {
      arg = arg.slice(offset);
    }
    ptr = realloc(ptr, len, (len = offset + arg.length * 3), 1) >>> 0;
    const view = getUint8ArrayMemory0().subarray(ptr + offset, ptr + len);
    const ret = encodeString(arg, view);

    offset += ret.written;
    ptr = realloc(ptr, len, offset, 1) >>> 0;
  }

  WASM_VECTOR_LEN = offset;
  return ptr;
}
/**
 * @param {string} candidate
 * @param {string} context
 * @returns {boolean}
 */
export function is_valid_explicit_code(candidate, context) {
  const ptr0 = passStringToWasm0(candidate, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
  const len0 = WASM_VECTOR_LEN;
  const ptr1 = passStringToWasm0(context, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
  const len1 = WASM_VECTOR_LEN;
  const ret = wasm.is_valid_explicit_code(ptr0, len0, ptr1, len1);
  return ret !== 0;
}

/**
 * @param {string} code
 * @param {string} subject
 * @returns {boolean}
 */
export function is_subject_domain_token(code, subject) {
  const ptr0 = passStringToWasm0(code, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
  const len0 = WASM_VECTOR_LEN;
  const ptr1 = passStringToWasm0(subject, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
  const len1 = WASM_VECTOR_LEN;
  const ret = wasm.is_subject_domain_token(ptr0, len0, ptr1, len1);
  return ret !== 0;
}

/**
 * @param {string} body
 * @returns {string | undefined}
 */
export function extract_explicit_verification_code(body) {
  try {
    const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
    const ptr0 = passStringToWasm0(body, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
    const len0 = WASM_VECTOR_LEN;
    wasm.extract_explicit_verification_code(retptr, ptr0, len0);
    var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
    var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
    let v2;
    if (r0 !== 0) {
      v2 = getStringFromWasm0(r0, r1).slice();
      wasm.__wbindgen_export_0(r0, r1 * 1, 1);
    }
    return v2;
  } finally {
    wasm.__wbindgen_add_to_stack_pointer(16);
  }
}

/**
 * @param {string} candidate
 * @param {string} context
 * @returns {AntiPatternMatch}
 */
export function check_anti_patterns_fast(candidate, context) {
  const ptr0 = passStringToWasm0(candidate, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
  const len0 = WASM_VECTOR_LEN;
  const ptr1 = passStringToWasm0(context, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
  const len1 = WASM_VECTOR_LEN;
  const ret = wasm.check_anti_patterns_fast(ptr0, len0, ptr1, len1);
  return AntiPatternMatch.__wrap(ret);
}

/**
 * @param {string} url
 * @returns {UrlVerificationResult}
 */
export function analyze_activation_url_fast(url) {
  const ptr0 = passStringToWasm0(url, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
  const len0 = WASM_VECTOR_LEN;
  const ret = wasm.analyze_activation_url_fast(ptr0, len0);
  return UrlVerificationResult.__wrap(ret);
}

/**
 * @param {string} url
 * @returns {string | undefined}
 */
export function extract_code_from_url_fast(url) {
  try {
    const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
    const ptr0 = passStringToWasm0(url, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
    const len0 = WASM_VECTOR_LEN;
    wasm.extract_code_from_url_fast(retptr, ptr0, len0);
    var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
    var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
    let v2;
    if (r0 !== 0) {
      v2 = getStringFromWasm0(r0, r1).slice();
      wasm.__wbindgen_export_0(r0, r1 * 1, 1);
    }
    return v2;
  } finally {
    wasm.__wbindgen_add_to_stack_pointer(16);
  }
}

function passArray8ToWasm0(arg, malloc) {
  const ptr = malloc(arg.length * 1, 1) >>> 0;
  getUint8ArrayMemory0().set(arg, ptr / 1);
  WASM_VECTOR_LEN = arg.length;
  return ptr;
}
/**
 * @param {Int8Array} q_weights
 * @param {Float32Array} scales
 * @param {number} rows
 * @param {number} cols
 * @param {Float32Array} out
 */
export function dequantize_int8_matrix_fast(q_weights, scales, rows, cols, out) {
  const ptr0 = passArray8ToWasm0(q_weights, wasm.__wbindgen_export_1);
  const len0 = WASM_VECTOR_LEN;
  const ptr1 = passArrayF32ToWasm0(scales, wasm.__wbindgen_export_1);
  const len1 = WASM_VECTOR_LEN;
  var ptr2 = passArrayF32ToWasm0(out, wasm.__wbindgen_export_1);
  var len2 = WASM_VECTOR_LEN;
  wasm.dequantize_int8_matrix_fast(
    ptr0,
    len0,
    ptr1,
    len1,
    rows,
    cols,
    ptr2,
    len2,
    addHeapObject(out)
  );
}

/**
 * @param {Uint8Array} raw_bytes
 * @param {Float32Array} out
 */
export function decode_float32_bytes_into(raw_bytes, out) {
  const ptr0 = passArray8ToWasm0(raw_bytes, wasm.__wbindgen_export_1);
  const len0 = WASM_VECTOR_LEN;
  var ptr1 = passArrayF32ToWasm0(out, wasm.__wbindgen_export_1);
  var len1 = WASM_VECTOR_LEN;
  wasm.decode_float32_bytes_into(ptr0, len0, ptr1, len1, addHeapObject(out));
}

/**
 * @param {number} status_code
 * @param {string} error_message
 * @returns {NetworkResponseClassification}
 */
export function classify_http_network_response_fast(status_code, error_message) {
  const ptr0 = passStringToWasm0(error_message, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
  const len0 = WASM_VECTOR_LEN;
  const ret = wasm.classify_http_network_response_fast(status_code, ptr0, len0);
  return NetworkResponseClassification.__wrap(ret);
}

/**
 * @param {string} json_text
 * @returns {boolean}
 */
export function validate_inbox_payload_shape_fast(json_text) {
  const ptr0 = passStringToWasm0(json_text, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
  const len0 = WASM_VECTOR_LEN;
  const ret = wasm.validate_inbox_payload_shape_fast(ptr0, len0);
  return ret !== 0;
}

/**
 * @param {string} _tag
 * @param {string} input_type
 * @param {string} name
 * @param {string} id
 * @param {string} placeholder
 * @param {string} aria_label
 * @param {string} label_text
 * @param {number} max_length
 * @returns {FieldClassificationResult}
 */
export function classify_field_features_fast(
  _tag,
  input_type,
  name,
  id,
  placeholder,
  aria_label,
  label_text,
  max_length
) {
  const ptr0 = passStringToWasm0(_tag, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
  const len0 = WASM_VECTOR_LEN;
  const ptr1 = passStringToWasm0(input_type, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
  const len1 = WASM_VECTOR_LEN;
  const ptr2 = passStringToWasm0(name, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
  const len2 = WASM_VECTOR_LEN;
  const ptr3 = passStringToWasm0(id, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
  const len3 = WASM_VECTOR_LEN;
  const ptr4 = passStringToWasm0(placeholder, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
  const len4 = WASM_VECTOR_LEN;
  const ptr5 = passStringToWasm0(aria_label, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
  const len5 = WASM_VECTOR_LEN;
  const ptr6 = passStringToWasm0(label_text, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
  const len6 = WASM_VECTOR_LEN;
  const ret = wasm.classify_field_features_fast(
    ptr0,
    len0,
    ptr1,
    len1,
    ptr2,
    len2,
    ptr3,
    len3,
    ptr4,
    len4,
    ptr5,
    len5,
    ptr6,
    len6,
    max_length
  );
  return FieldClassificationResult.__wrap(ret);
}

/**
 * @param {Float32Array} refined_latents
 * @param {number} k
 * @param {number} d_pointer
 * @param {Float32Array} score_weights
 * @param {Float32Array | null | undefined} score_bias
 * @param {Float32Array} null_latent
 * @param {Float32Array} null_score_weights
 * @param {Float32Array | null | undefined} null_score_bias
 * @param {number} temperature
 * @param {Float32Array} probs_out
 * @param {Float32Array} win_latent_out
 * @returns {number}
 */
export function score_candidates_and_aggregate(
  refined_latents,
  k,
  d_pointer,
  score_weights,
  score_bias,
  null_latent,
  null_score_weights,
  null_score_bias,
  temperature,
  probs_out,
  win_latent_out
) {
  const ptr0 = passArrayF32ToWasm0(refined_latents, wasm.__wbindgen_export_1);
  const len0 = WASM_VECTOR_LEN;
  const ptr1 = passArrayF32ToWasm0(score_weights, wasm.__wbindgen_export_1);
  const len1 = WASM_VECTOR_LEN;
  var ptr2 = isLikeNone(score_bias) ? 0 : passArrayF32ToWasm0(score_bias, wasm.__wbindgen_export_1);
  var len2 = WASM_VECTOR_LEN;
  const ptr3 = passArrayF32ToWasm0(null_latent, wasm.__wbindgen_export_1);
  const len3 = WASM_VECTOR_LEN;
  const ptr4 = passArrayF32ToWasm0(null_score_weights, wasm.__wbindgen_export_1);
  const len4 = WASM_VECTOR_LEN;
  var ptr5 = isLikeNone(null_score_bias)
    ? 0
    : passArrayF32ToWasm0(null_score_bias, wasm.__wbindgen_export_1);
  var len5 = WASM_VECTOR_LEN;
  var ptr6 = passArrayF32ToWasm0(probs_out, wasm.__wbindgen_export_1);
  var len6 = WASM_VECTOR_LEN;
  var ptr7 = passArrayF32ToWasm0(win_latent_out, wasm.__wbindgen_export_1);
  var len7 = WASM_VECTOR_LEN;
  const ret = wasm.score_candidates_and_aggregate(
    ptr0,
    len0,
    k,
    d_pointer,
    ptr1,
    len1,
    ptr2,
    len2,
    ptr3,
    len3,
    ptr4,
    len4,
    ptr5,
    len5,
    temperature,
    ptr6,
    len6,
    addHeapObject(probs_out),
    ptr7,
    len7,
    addHeapObject(win_latent_out)
  );
  return ret;
}

/**
 * @param {Float32Array} z_doc
 * @param {Float32Array} z_otp_win
 * @param {Float32Array} z_link_win
 * @param {Float32Array | null | undefined} otp_geom
 * @param {Float32Array | null | undefined} link_geom
 * @param {Float32Array} scalar_features
 * @param {Float32Array} out
 */
export function assemble_action_feature_vector(
  z_doc,
  z_otp_win,
  z_link_win,
  otp_geom,
  link_geom,
  scalar_features,
  out
) {
  const ptr0 = passArrayF32ToWasm0(z_doc, wasm.__wbindgen_export_1);
  const len0 = WASM_VECTOR_LEN;
  const ptr1 = passArrayF32ToWasm0(z_otp_win, wasm.__wbindgen_export_1);
  const len1 = WASM_VECTOR_LEN;
  const ptr2 = passArrayF32ToWasm0(z_link_win, wasm.__wbindgen_export_1);
  const len2 = WASM_VECTOR_LEN;
  var ptr3 = isLikeNone(otp_geom) ? 0 : passArrayF32ToWasm0(otp_geom, wasm.__wbindgen_export_1);
  var len3 = WASM_VECTOR_LEN;
  var ptr4 = isLikeNone(link_geom) ? 0 : passArrayF32ToWasm0(link_geom, wasm.__wbindgen_export_1);
  var len4 = WASM_VECTOR_LEN;
  const ptr5 = passArrayF32ToWasm0(scalar_features, wasm.__wbindgen_export_1);
  const len5 = WASM_VECTOR_LEN;
  var ptr6 = passArrayF32ToWasm0(out, wasm.__wbindgen_export_1);
  var len6 = WASM_VECTOR_LEN;
  wasm.assemble_action_feature_vector(
    ptr0,
    len0,
    ptr1,
    len1,
    ptr2,
    len2,
    ptr3,
    len3,
    ptr4,
    len4,
    ptr5,
    len5,
    ptr6,
    len6,
    addHeapObject(out)
  );
}

/**
 * @param {Float32Array} res_a
 * @param {number} res_a_off
 * @param {Float32Array} res_b
 * @param {number} res_b_off
 * @param {Float32Array} gamma
 * @param {Float32Array} out
 * @param {number} out_off
 * @param {number} dim
 */
export function rms_norm_residual_into(
  res_a,
  res_a_off,
  res_b,
  res_b_off,
  gamma,
  out,
  out_off,
  dim
) {
  const ptr0 = passArrayF32ToWasm0(res_a, wasm.__wbindgen_export_1);
  const len0 = WASM_VECTOR_LEN;
  const ptr1 = passArrayF32ToWasm0(res_b, wasm.__wbindgen_export_1);
  const len1 = WASM_VECTOR_LEN;
  const ptr2 = passArrayF32ToWasm0(gamma, wasm.__wbindgen_export_1);
  const len2 = WASM_VECTOR_LEN;
  var ptr3 = passArrayF32ToWasm0(out, wasm.__wbindgen_export_1);
  var len3 = WASM_VECTOR_LEN;
  wasm.rms_norm_residual_into(
    ptr0,
    len0,
    res_a_off,
    ptr1,
    len1,
    res_b_off,
    ptr2,
    len2,
    ptr3,
    len3,
    addHeapObject(out),
    out_off,
    dim
  );
}

/**
 * @param {Float32Array} arr
 * @param {number} len
 * @param {number} temperature
 */
export function softmax_in_place(arr, len, temperature) {
  var ptr0 = passArrayF32ToWasm0(arr, wasm.__wbindgen_export_1);
  var len0 = WASM_VECTOR_LEN;
  wasm.softmax_in_place(ptr0, len0, addHeapObject(arr), len, temperature);
}

/**
 * Bi-directional multi-scale depthwise convolution (k=3 and dilated k=5)
 * @param {Float32Array} e
 * @param {Float32Array} dw_k3
 * @param {Float32Array} dw_k5_dil2
 * @param {Float32Array} out
 * @param {number} seq_len
 */
export function depthwise_conv_into(e, dw_k3, dw_k5_dil2, out, seq_len) {
  const ptr0 = passArrayF32ToWasm0(e, wasm.__wbindgen_export_1);
  const len0 = WASM_VECTOR_LEN;
  const ptr1 = passArrayF32ToWasm0(dw_k3, wasm.__wbindgen_export_1);
  const len1 = WASM_VECTOR_LEN;
  const ptr2 = passArrayF32ToWasm0(dw_k5_dil2, wasm.__wbindgen_export_1);
  const len2 = WASM_VECTOR_LEN;
  var ptr3 = passArrayF32ToWasm0(out, wasm.__wbindgen_export_1);
  var len3 = WASM_VECTOR_LEN;
  wasm.depthwise_conv_into(
    ptr0,
    len0,
    ptr1,
    len1,
    ptr2,
    len2,
    ptr3,
    len3,
    addHeapObject(out),
    seq_len
  );
}

/**
 * Pointwise Gated Linear Unit (GLU) + Residual RMSNorm
 * @param {Float32Array} e
 * @param {Float32Array} glu_raw
 * @param {Float32Array} norm1_gamma
 * @param {Float32Array} x1_out
 * @param {number} seq_len
 */
export function pointwise_glu_residual_norm(e, glu_raw, norm1_gamma, x1_out, seq_len) {
  const ptr0 = passArrayF32ToWasm0(e, wasm.__wbindgen_export_1);
  const len0 = WASM_VECTOR_LEN;
  const ptr1 = passArrayF32ToWasm0(glu_raw, wasm.__wbindgen_export_1);
  const len1 = WASM_VECTOR_LEN;
  const ptr2 = passArrayF32ToWasm0(norm1_gamma, wasm.__wbindgen_export_1);
  const len2 = WASM_VECTOR_LEN;
  var ptr3 = passArrayF32ToWasm0(x1_out, wasm.__wbindgen_export_1);
  var len3 = WASM_VECTOR_LEN;
  wasm.pointwise_glu_residual_norm(
    ptr0,
    len0,
    ptr1,
    len1,
    ptr2,
    len2,
    ptr3,
    len3,
    addHeapObject(x1_out),
    seq_len
  );
}

/**
 * 4-Head Self-Attention with relative position bias
 * @param {Float32Array} qkv
 * @param {Float32Array} rel_pos_bias
 * @param {Float32Array} attn_out
 * @param {number} seq_len
 */
export function multi_head_attention_into(qkv, rel_pos_bias, attn_out, seq_len) {
  const ptr0 = passArrayF32ToWasm0(qkv, wasm.__wbindgen_export_1);
  const len0 = WASM_VECTOR_LEN;
  const ptr1 = passArrayF32ToWasm0(rel_pos_bias, wasm.__wbindgen_export_1);
  const len1 = WASM_VECTOR_LEN;
  var ptr2 = passArrayF32ToWasm0(attn_out, wasm.__wbindgen_export_1);
  var len2 = WASM_VECTOR_LEN;
  wasm.multi_head_attention_into(
    ptr0,
    len0,
    ptr1,
    len1,
    ptr2,
    len2,
    addHeapObject(attn_out),
    seq_len
  );
}

let cachedUint32ArrayMemory0 = null;

function getUint32ArrayMemory0() {
  if (cachedUint32ArrayMemory0 === null || cachedUint32ArrayMemory0.byteLength === 0) {
    cachedUint32ArrayMemory0 = new Uint32Array(wasm.memory.buffer);
  }
  return cachedUint32ArrayMemory0;
}

function passArray32ToWasm0(arg, malloc) {
  const ptr = malloc(arg.length * 4, 4) >>> 0;
  getUint32ArrayMemory0().set(arg, ptr / 4);
  WASM_VECTOR_LEN = arg.length;
  return ptr;
}
/**
 * @param {Float32Array} h
 * @param {number} seq_len
 * @param {Uint32Array} positions
 * @param {Float32Array} h_span_out
 * @param {Float32Array} h_left_out
 * @param {Float32Array} h_right_out
 */
export function pool_directional_windows(
  h,
  seq_len,
  positions,
  h_span_out,
  h_left_out,
  h_right_out
) {
  const ptr0 = passArrayF32ToWasm0(h, wasm.__wbindgen_export_1);
  const len0 = WASM_VECTOR_LEN;
  const ptr1 = passArray32ToWasm0(positions, wasm.__wbindgen_export_1);
  const len1 = WASM_VECTOR_LEN;
  var ptr2 = passArrayF32ToWasm0(h_span_out, wasm.__wbindgen_export_1);
  var len2 = WASM_VECTOR_LEN;
  var ptr3 = passArrayF32ToWasm0(h_left_out, wasm.__wbindgen_export_1);
  var len3 = WASM_VECTOR_LEN;
  var ptr4 = passArrayF32ToWasm0(h_right_out, wasm.__wbindgen_export_1);
  var len4 = WASM_VECTOR_LEN;
  wasm.pool_directional_windows(
    ptr0,
    len0,
    seq_len,
    ptr1,
    len1,
    ptr2,
    len2,
    addHeapObject(h_span_out),
    ptr3,
    len3,
    addHeapObject(h_left_out),
    ptr4,
    len4,
    addHeapObject(h_right_out)
  );
}

/**
 * @param {Float32Array} q
 * @param {Float32Array} h
 * @param {number} seq_len
 * @param {Float32Array} out_ctx
 * @param {Float32Array} attn_scratch
 */
export function cross_attend_context(q, h, seq_len, out_ctx, attn_scratch) {
  const ptr0 = passArrayF32ToWasm0(q, wasm.__wbindgen_export_1);
  const len0 = WASM_VECTOR_LEN;
  const ptr1 = passArrayF32ToWasm0(h, wasm.__wbindgen_export_1);
  const len1 = WASM_VECTOR_LEN;
  var ptr2 = passArrayF32ToWasm0(out_ctx, wasm.__wbindgen_export_1);
  var len2 = WASM_VECTOR_LEN;
  var ptr3 = passArrayF32ToWasm0(attn_scratch, wasm.__wbindgen_export_1);
  var len3 = WASM_VECTOR_LEN;
  wasm.cross_attend_context(
    ptr0,
    len0,
    ptr1,
    len1,
    seq_len,
    ptr2,
    len2,
    addHeapObject(out_ctx),
    ptr3,
    len3,
    addHeapObject(attn_scratch)
  );
}

/**
 * Set Interaction between rival candidate latents:
 * rival_buf = max_{j != i} (latent_j), diff = latent_i - rival_buf
 * @param {Float32Array} latents
 * @param {number} k
 * @param {number} d_pointer
 * @param {Float32Array} weights
 * @param {Float32Array | null | undefined} bias
 * @param {Float32Array} out_refined
 */
export function candidate_set_interaction(latents, k, d_pointer, weights, bias, out_refined) {
  const ptr0 = passArrayF32ToWasm0(latents, wasm.__wbindgen_export_1);
  const len0 = WASM_VECTOR_LEN;
  const ptr1 = passArrayF32ToWasm0(weights, wasm.__wbindgen_export_1);
  const len1 = WASM_VECTOR_LEN;
  var ptr2 = isLikeNone(bias) ? 0 : passArrayF32ToWasm0(bias, wasm.__wbindgen_export_1);
  var len2 = WASM_VECTOR_LEN;
  var ptr3 = passArrayF32ToWasm0(out_refined, wasm.__wbindgen_export_1);
  var len3 = WASM_VECTOR_LEN;
  wasm.candidate_set_interaction(
    ptr0,
    len0,
    k,
    d_pointer,
    ptr1,
    len1,
    ptr2,
    len2,
    ptr3,
    len3,
    addHeapObject(out_refined)
  );
}

/**
 * @param {string} password
 * @returns {PasswordStrengthResult}
 */
export function calculate_password_strength_fast(password) {
  const ptr0 = passStringToWasm0(password, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
  const len0 = WASM_VECTOR_LEN;
  const ret = wasm.calculate_password_strength_fast(ptr0, len0);
  return PasswordStrengthResult.__wrap(ret);
}

/**
 * @param {number} seed
 * @returns {string}
 */
export function generate_human_like_username(seed) {
  let deferred1_0;
  let deferred1_1;
  try {
    const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
    wasm.generate_human_like_username(retptr, seed);
    var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
    var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
    deferred1_0 = r0;
    deferred1_1 = r1;
    return getStringFromWasm0(r0, r1);
  } finally {
    wasm.__wbindgen_add_to_stack_pointer(16);
    wasm.__wbindgen_export_0(deferred1_0, deferred1_1, 1);
  }
}

/**
 * @param {string} s
 * @param {number | null} [seed]
 * @returns {number}
 */
export function fnv1a_hash(s, seed) {
  const ptr0 = passStringToWasm0(s, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
  const len0 = WASM_VECTOR_LEN;
  const ret = wasm.fnv1a_hash(ptr0, len0, isLikeNone(seed) ? 0x100000001 : seed >>> 0);
  return ret >>> 0;
}

/**
 * @param {string} s
 * @returns {number}
 */
export function shannon_entropy(s) {
  const ptr0 = passStringToWasm0(s, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
  const len0 = WASM_VECTOR_LEN;
  const ret = wasm.shannon_entropy(ptr0, len0);
  return ret;
}

let cachedUint16ArrayMemory0 = null;

function getUint16ArrayMemory0() {
  if (cachedUint16ArrayMemory0 === null || cachedUint16ArrayMemory0.byteLength === 0) {
    cachedUint16ArrayMemory0 = new Uint16Array(wasm.memory.buffer);
  }
  return cachedUint16ArrayMemory0;
}

function getArrayU16FromWasm0(ptr, len) {
  ptr = ptr >>> 0;
  return getUint16ArrayMemory0().subarray(ptr / 2, ptr / 2 + len);
}
/**
 * @param {string} tok
 * @returns {Uint16Array}
 */
export function char_3gram_buckets(tok) {
  try {
    const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
    const ptr0 = passStringToWasm0(tok, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
    const len0 = WASM_VECTOR_LEN;
    wasm.char_3gram_buckets(retptr, ptr0, len0);
    var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
    var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
    var v2 = getArrayU16FromWasm0(r0, r1).slice();
    wasm.__wbindgen_export_0(r0, r1 * 2, 2);
    return v2;
  } finally {
    wasm.__wbindgen_add_to_stack_pointer(16);
  }
}

/**
 * @param {string} code
 * @returns {Uint16Array}
 */
export function extract_code_morph_char_ids(code) {
  try {
    const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
    const ptr0 = passStringToWasm0(code, wasm.__wbindgen_export_1, wasm.__wbindgen_export_2);
    const len0 = WASM_VECTOR_LEN;
    wasm.extract_code_morph_char_ids(retptr, ptr0, len0);
    var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
    var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
    var v2 = getArrayU16FromWasm0(r0, r1).slice();
    wasm.__wbindgen_export_0(r0, r1 * 2, 2);
    return v2;
  } finally {
    wasm.__wbindgen_add_to_stack_pointer(16);
  }
}

function passArray16ToWasm0(arg, malloc) {
  const ptr = malloc(arg.length * 2, 2) >>> 0;
  getUint16ArrayMemory0().set(arg, ptr / 2);
  WASM_VECTOR_LEN = arg.length;
  return ptr;
}
/**
 * @enum {0 | 1 | 2}
 */
export const CircuitState = Object.freeze({
  Closed: 0,
  0: 'Closed',
  Open: 1,
  1: 'Open',
  HalfOpen: 2,
  2: 'HalfOpen',
});

const AdaptivePollingCoreFinalization =
  typeof FinalizationRegistry === 'undefined'
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry((ptr) => wasm.__wbg_adaptivepollingcore_free(ptr >>> 0, 1));

export class AdaptivePollingCore {
  __destroy_into_raw() {
    const ptr = this.__wbg_ptr;
    this.__wbg_ptr = 0;
    AdaptivePollingCoreFinalization.unregister(this);
    return ptr;
  }

  free() {
    const ptr = this.__destroy_into_raw();
    wasm.__wbg_adaptivepollingcore_free(ptr, 0);
  }
  /**
   * @returns {CircuitState}
   */
  current_state() {
    const ret = wasm.adaptivepollingcore_current_state(this.__wbg_ptr);
    return ret;
  }
  /**
   * @param {number} now
   * @returns {boolean}
   */
  allows_request(now) {
    const ret = wasm.adaptivepollingcore_allows_request(this.__wbg_ptr, now);
    return ret !== 0;
  }
  /**
   * @param {boolean} is_auth_error
   * @param {number} now
   * @returns {number}
   */
  record_failure(is_auth_error, now) {
    const ret = wasm.adaptivepollingcore_record_failure(this.__wbg_ptr, is_auth_error, now);
    return ret;
  }
  /**
   * @param {number} now
   */
  record_request(now) {
    wasm.adaptivepollingcore_record_request(this.__wbg_ptr, now);
  }
  record_success() {
    wasm.adaptivepollingcore_record_success(this.__wbg_ptr);
  }
  /**
   * @param {number} now
   * @param {number} window_ms
   * @param {number} max_per_window
   * @returns {boolean}
   */
  is_rate_limited(now, window_ms, max_per_window) {
    const ret = wasm.adaptivepollingcore_is_rate_limited(
      this.__wbg_ptr,
      now,
      window_ms,
      max_per_window
    );
    return ret !== 0;
  }
  constructor() {
    const ret = wasm.adaptivepollingcore_new();
    this.__wbg_ptr = ret >>> 0;
    AdaptivePollingCoreFinalization.register(this, this.__wbg_ptr, this);
    return this;
  }
  reset() {
    wasm.adaptivepollingcore_reset(this.__wbg_ptr);
  }
  /**
   * @returns {number}
   */
  failures() {
    const ret = wasm.adaptivepollingcore_failures(this.__wbg_ptr);
    return ret >>> 0;
  }
}

const AntiPatternMatchFinalization =
  typeof FinalizationRegistry === 'undefined'
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry((ptr) => wasm.__wbg_antipatternmatch_free(ptr >>> 0, 1));

export class AntiPatternMatch {
  static __wrap(ptr) {
    ptr = ptr >>> 0;
    const obj = Object.create(AntiPatternMatch.prototype);
    obj.__wbg_ptr = ptr;
    AntiPatternMatchFinalization.register(obj, obj.__wbg_ptr, obj);
    return obj;
  }

  __destroy_into_raw() {
    const ptr = this.__wbg_ptr;
    this.__wbg_ptr = 0;
    AntiPatternMatchFinalization.unregister(this);
    return ptr;
  }

  free() {
    const ptr = this.__destroy_into_raw();
    wasm.__wbg_antipatternmatch_free(ptr, 0);
  }
  /**
   * @returns {boolean}
   */
  get is_rejected() {
    const ret = wasm.__wbg_get_antipatternmatch_is_rejected(this.__wbg_ptr);
    return ret !== 0;
  }
  /**
   * @param {boolean} arg0
   */
  set is_rejected(arg0) {
    wasm.__wbg_set_antipatternmatch_is_rejected(this.__wbg_ptr, arg0);
  }
  /**
   * @returns {number}
   */
  get penalty_points() {
    const ret = wasm.__wbg_get_antipatternmatch_penalty_points(this.__wbg_ptr);
    return ret;
  }
  /**
   * @param {number} arg0
   */
  set penalty_points(arg0) {
    wasm.__wbg_set_antipatternmatch_penalty_points(this.__wbg_ptr, arg0);
  }
}

const FieldClassificationResultFinalization =
  typeof FinalizationRegistry === 'undefined'
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry((ptr) => wasm.__wbg_fieldclassificationresult_free(ptr >>> 0, 1));

export class FieldClassificationResult {
  static __wrap(ptr) {
    ptr = ptr >>> 0;
    const obj = Object.create(FieldClassificationResult.prototype);
    obj.__wbg_ptr = ptr;
    FieldClassificationResultFinalization.register(obj, obj.__wbg_ptr, obj);
    return obj;
  }

  __destroy_into_raw() {
    const ptr = this.__wbg_ptr;
    this.__wbg_ptr = 0;
    FieldClassificationResultFinalization.unregister(this);
    return ptr;
  }

  free() {
    const ptr = this.__destroy_into_raw();
    wasm.__wbg_fieldclassificationresult_free(ptr, 0);
  }
  /**
   * @returns {boolean}
   */
  get is_email() {
    const ret = wasm.__wbg_get_antipatternmatch_is_rejected(this.__wbg_ptr);
    return ret !== 0;
  }
  /**
   * @param {boolean} arg0
   */
  set is_email(arg0) {
    wasm.__wbg_set_antipatternmatch_is_rejected(this.__wbg_ptr, arg0);
  }
  /**
   * @returns {boolean}
   */
  get is_password() {
    const ret = wasm.__wbg_get_fieldclassificationresult_is_password(this.__wbg_ptr);
    return ret !== 0;
  }
  /**
   * @param {boolean} arg0
   */
  set is_password(arg0) {
    wasm.__wbg_set_fieldclassificationresult_is_password(this.__wbg_ptr, arg0);
  }
  /**
   * @returns {boolean}
   */
  get is_otp() {
    const ret = wasm.__wbg_get_fieldclassificationresult_is_otp(this.__wbg_ptr);
    return ret !== 0;
  }
  /**
   * @param {boolean} arg0
   */
  set is_otp(arg0) {
    wasm.__wbg_set_fieldclassificationresult_is_otp(this.__wbg_ptr, arg0);
  }
  /**
   * @returns {boolean}
   */
  get is_username() {
    const ret = wasm.__wbg_get_fieldclassificationresult_is_username(this.__wbg_ptr);
    return ret !== 0;
  }
  /**
   * @param {boolean} arg0
   */
  set is_username(arg0) {
    wasm.__wbg_set_fieldclassificationresult_is_username(this.__wbg_ptr, arg0);
  }
  /**
   * @returns {boolean}
   */
  get is_hard_negative() {
    const ret = wasm.__wbg_get_fieldclassificationresult_is_hard_negative(this.__wbg_ptr);
    return ret !== 0;
  }
  /**
   * @param {boolean} arg0
   */
  set is_hard_negative(arg0) {
    wasm.__wbg_set_fieldclassificationresult_is_hard_negative(this.__wbg_ptr, arg0);
  }
  /**
   * @returns {number}
   */
  get confidence() {
    const ret = wasm.__wbg_get_fieldclassificationresult_confidence(this.__wbg_ptr);
    return ret;
  }
  /**
   * @param {number} arg0
   */
  set confidence(arg0) {
    wasm.__wbg_set_fieldclassificationresult_confidence(this.__wbg_ptr, arg0);
  }
}

const GhostNetWasmEngineFinalization =
  typeof FinalizationRegistry === 'undefined'
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry((ptr) => wasm.__wbg_ghostnetwasmengine_free(ptr >>> 0, 1));

export class GhostNetWasmEngine {
  __destroy_into_raw() {
    const ptr = this.__wbg_ptr;
    this.__wbg_ptr = 0;
    GhostNetWasmEngineFinalization.unregister(this);
    return ptr;
  }

  free() {
    const ptr = this.__destroy_into_raw();
    wasm.__wbg_ghostnetwasmengine_free(ptr, 0);
  }
  /**
   * Runs Tower 3 (Cross-Modal Latent Action Reasoner).
   * meta: up to 28-element f32 slice (zero-padded if shorter).
   * @param {Float32Array} meta
   * @param {Float32Array} out_action_probs
   */
  score_action(meta, out_action_probs) {
    const ptr0 = passArrayF32ToWasm0(meta, wasm.__wbindgen_export_1);
    const len0 = WASM_VECTOR_LEN;
    var ptr1 = passArrayF32ToWasm0(out_action_probs, wasm.__wbindgen_export_1);
    var len1 = WASM_VECTOR_LEN;
    wasm.ghostnetwasmengine_score_action(
      this.__wbg_ptr,
      ptr0,
      len0,
      ptr1,
      len1,
      addHeapObject(out_action_probs)
    );
  }
  /**
   * @param {Uint16Array} vocab_ids
   * @param {Uint16Array} char_ids
   * @param {Uint8Array} zone_ids
   * @param {number} seq_len
   * @param {Float32Array} out_intent_probs
   */
  encode_and_intent(vocab_ids, char_ids, zone_ids, seq_len, out_intent_probs) {
    const ptr0 = passArray16ToWasm0(vocab_ids, wasm.__wbindgen_export_1);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passArray16ToWasm0(char_ids, wasm.__wbindgen_export_1);
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passArray8ToWasm0(zone_ids, wasm.__wbindgen_export_1);
    const len2 = WASM_VECTOR_LEN;
    var ptr3 = passArrayF32ToWasm0(out_intent_probs, wasm.__wbindgen_export_1);
    var len3 = WASM_VECTOR_LEN;
    wasm.ghostnetwasmengine_encode_and_intent(
      this.__wbg_ptr,
      ptr0,
      len0,
      ptr1,
      len1,
      ptr2,
      len2,
      seq_len,
      ptr3,
      len3,
      addHeapObject(out_intent_probs)
    );
  }
  /**
   * Runs Tower 2A (OTP Pointer).
   * pos_flat: packed positions, pos_offsets: length k+1 slice of start offsets into pos_flat.
   * morph_ids: k * 4 u16s, geoms: k * 20 f32s.
   * Writes k+1 probabilities into out_probs.
   * @param {number} k
   * @param {Uint16Array} pos_flat
   * @param {Uint16Array} pos_offsets
   * @param {Uint16Array} morph_ids
   * @param {Float32Array} geoms
   * @param {Float32Array} out_probs
   */
  score_otp_candidates(k, pos_flat, pos_offsets, morph_ids, geoms, out_probs) {
    const ptr0 = passArray16ToWasm0(pos_flat, wasm.__wbindgen_export_1);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passArray16ToWasm0(pos_offsets, wasm.__wbindgen_export_1);
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passArray16ToWasm0(morph_ids, wasm.__wbindgen_export_1);
    const len2 = WASM_VECTOR_LEN;
    const ptr3 = passArrayF32ToWasm0(geoms, wasm.__wbindgen_export_1);
    const len3 = WASM_VECTOR_LEN;
    var ptr4 = passArrayF32ToWasm0(out_probs, wasm.__wbindgen_export_1);
    var len4 = WASM_VECTOR_LEN;
    wasm.ghostnetwasmengine_score_otp_candidates(
      this.__wbg_ptr,
      k,
      ptr0,
      len0,
      ptr1,
      len1,
      ptr2,
      len2,
      ptr3,
      len3,
      ptr4,
      len4,
      addHeapObject(out_probs)
    );
  }
  /**
   * Runs Tower 2B (Link Pointer).
   * url_toks_flat: packed (vocabId, c0, c1, c2) quadruples, url_tok_offsets: length m+1 slice (in quadruples).
   * geoms: m * 16 f32s.
   * @param {number} m
   * @param {Uint16Array} pos_flat
   * @param {Uint16Array} pos_offsets
   * @param {Uint16Array} url_toks_flat
   * @param {Uint16Array} url_tok_offsets
   * @param {Float32Array} geoms
   * @param {Float32Array} out_probs
   */
  score_link_candidates(
    m,
    pos_flat,
    pos_offsets,
    url_toks_flat,
    url_tok_offsets,
    geoms,
    out_probs
  ) {
    const ptr0 = passArray16ToWasm0(pos_flat, wasm.__wbindgen_export_1);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passArray16ToWasm0(pos_offsets, wasm.__wbindgen_export_1);
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passArray16ToWasm0(url_toks_flat, wasm.__wbindgen_export_1);
    const len2 = WASM_VECTOR_LEN;
    const ptr3 = passArray16ToWasm0(url_tok_offsets, wasm.__wbindgen_export_1);
    const len3 = WASM_VECTOR_LEN;
    const ptr4 = passArrayF32ToWasm0(geoms, wasm.__wbindgen_export_1);
    const len4 = WASM_VECTOR_LEN;
    var ptr5 = passArrayF32ToWasm0(out_probs, wasm.__wbindgen_export_1);
    var len5 = WASM_VECTOR_LEN;
    wasm.ghostnetwasmengine_score_link_candidates(
      this.__wbg_ptr,
      m,
      ptr0,
      len0,
      ptr1,
      len1,
      ptr2,
      len2,
      ptr3,
      len3,
      ptr4,
      len4,
      ptr5,
      len5,
      addHeapObject(out_probs)
    );
  }
  /**
   * @param {number} temp_intent
   * @param {number} temp_otp
   * @param {number} temp_link
   * @param {number} temp_action
   * @param {Float32Array} token_emb
   * @param {Float32Array} zone_emb
   * @param {Float32Array} code_char_emb
   * @param {Float32Array} dw_k3
   * @param {Float32Array} dw_k5_dil2
   * @param {Float32Array} pw_glu_w
   * @param {Float32Array} pw_glu_b
   * @param {Float32Array} norm1_gamma
   * @param {Float32Array} qkv_proj_w
   * @param {Float32Array} qkv_proj_b
   * @param {Float32Array} rel_pos_bias
   * @param {Float32Array} out_proj_w
   * @param {Float32Array} out_proj_b
   * @param {Float32Array} norm2_gamma
   * @param {Float32Array} ffn_w1_w
   * @param {Float32Array} ffn_w1_b
   * @param {Float32Array} ffn_w2_w
   * @param {Float32Array} ffn_w2_b
   * @param {Float32Array} norm3_gamma
   * @param {Float32Array} pool_proj_w
   * @param {Float32Array} pool_proj_b
   * @param {Float32Array} intent_head_w
   * @param {Float32Array} intent_head_b
   * @param {Float32Array} otp_cq_w
   * @param {Float32Array} otp_cq_b
   * @param {Float32Array} otp_sp_w
   * @param {Float32Array} otp_sp_b
   * @param {Float32Array} otp_si_w
   * @param {Float32Array} otp_si_b
   * @param {Float32Array} otp_sh_w
   * @param {Float32Array} otp_sh_b
   * @param {Float32Array} otp_np_w
   * @param {Float32Array} otp_np_b
   * @param {Float32Array} otp_ns_w
   * @param {Float32Array} otp_ns_b
   * @param {Float32Array} link_cq_w
   * @param {Float32Array} link_cq_b
   * @param {Float32Array} link_sp_w
   * @param {Float32Array} link_sp_b
   * @param {Float32Array} link_si_w
   * @param {Float32Array} link_si_b
   * @param {Float32Array} link_sh_w
   * @param {Float32Array} link_sh_b
   * @param {Float32Array} link_np_w
   * @param {Float32Array} link_np_b
   * @param {Float32Array} link_ns_w
   * @param {Float32Array} link_ns_b
   * @param {Float32Array} action_w1_w
   * @param {Float32Array} action_w1_b
   * @param {Float32Array} action_w2_w
   * @param {Float32Array} action_w2_b
   */
  constructor(
    temp_intent,
    temp_otp,
    temp_link,
    temp_action,
    token_emb,
    zone_emb,
    code_char_emb,
    dw_k3,
    dw_k5_dil2,
    pw_glu_w,
    pw_glu_b,
    norm1_gamma,
    qkv_proj_w,
    qkv_proj_b,
    rel_pos_bias,
    out_proj_w,
    out_proj_b,
    norm2_gamma,
    ffn_w1_w,
    ffn_w1_b,
    ffn_w2_w,
    ffn_w2_b,
    norm3_gamma,
    pool_proj_w,
    pool_proj_b,
    intent_head_w,
    intent_head_b,
    otp_cq_w,
    otp_cq_b,
    otp_sp_w,
    otp_sp_b,
    otp_si_w,
    otp_si_b,
    otp_sh_w,
    otp_sh_b,
    otp_np_w,
    otp_np_b,
    otp_ns_w,
    otp_ns_b,
    link_cq_w,
    link_cq_b,
    link_sp_w,
    link_sp_b,
    link_si_w,
    link_si_b,
    link_sh_w,
    link_sh_b,
    link_np_w,
    link_np_b,
    link_ns_w,
    link_ns_b,
    action_w1_w,
    action_w1_b,
    action_w2_w,
    action_w2_b
  ) {
    const ptr0 = passArrayF32ToWasm0(token_emb, wasm.__wbindgen_export_1);
    const len0 = WASM_VECTOR_LEN;
    const ptr1 = passArrayF32ToWasm0(zone_emb, wasm.__wbindgen_export_1);
    const len1 = WASM_VECTOR_LEN;
    const ptr2 = passArrayF32ToWasm0(code_char_emb, wasm.__wbindgen_export_1);
    const len2 = WASM_VECTOR_LEN;
    const ptr3 = passArrayF32ToWasm0(dw_k3, wasm.__wbindgen_export_1);
    const len3 = WASM_VECTOR_LEN;
    const ptr4 = passArrayF32ToWasm0(dw_k5_dil2, wasm.__wbindgen_export_1);
    const len4 = WASM_VECTOR_LEN;
    const ptr5 = passArrayF32ToWasm0(pw_glu_w, wasm.__wbindgen_export_1);
    const len5 = WASM_VECTOR_LEN;
    const ptr6 = passArrayF32ToWasm0(pw_glu_b, wasm.__wbindgen_export_1);
    const len6 = WASM_VECTOR_LEN;
    const ptr7 = passArrayF32ToWasm0(norm1_gamma, wasm.__wbindgen_export_1);
    const len7 = WASM_VECTOR_LEN;
    const ptr8 = passArrayF32ToWasm0(qkv_proj_w, wasm.__wbindgen_export_1);
    const len8 = WASM_VECTOR_LEN;
    const ptr9 = passArrayF32ToWasm0(qkv_proj_b, wasm.__wbindgen_export_1);
    const len9 = WASM_VECTOR_LEN;
    const ptr10 = passArrayF32ToWasm0(rel_pos_bias, wasm.__wbindgen_export_1);
    const len10 = WASM_VECTOR_LEN;
    const ptr11 = passArrayF32ToWasm0(out_proj_w, wasm.__wbindgen_export_1);
    const len11 = WASM_VECTOR_LEN;
    const ptr12 = passArrayF32ToWasm0(out_proj_b, wasm.__wbindgen_export_1);
    const len12 = WASM_VECTOR_LEN;
    const ptr13 = passArrayF32ToWasm0(norm2_gamma, wasm.__wbindgen_export_1);
    const len13 = WASM_VECTOR_LEN;
    const ptr14 = passArrayF32ToWasm0(ffn_w1_w, wasm.__wbindgen_export_1);
    const len14 = WASM_VECTOR_LEN;
    const ptr15 = passArrayF32ToWasm0(ffn_w1_b, wasm.__wbindgen_export_1);
    const len15 = WASM_VECTOR_LEN;
    const ptr16 = passArrayF32ToWasm0(ffn_w2_w, wasm.__wbindgen_export_1);
    const len16 = WASM_VECTOR_LEN;
    const ptr17 = passArrayF32ToWasm0(ffn_w2_b, wasm.__wbindgen_export_1);
    const len17 = WASM_VECTOR_LEN;
    const ptr18 = passArrayF32ToWasm0(norm3_gamma, wasm.__wbindgen_export_1);
    const len18 = WASM_VECTOR_LEN;
    const ptr19 = passArrayF32ToWasm0(pool_proj_w, wasm.__wbindgen_export_1);
    const len19 = WASM_VECTOR_LEN;
    const ptr20 = passArrayF32ToWasm0(pool_proj_b, wasm.__wbindgen_export_1);
    const len20 = WASM_VECTOR_LEN;
    const ptr21 = passArrayF32ToWasm0(intent_head_w, wasm.__wbindgen_export_1);
    const len21 = WASM_VECTOR_LEN;
    const ptr22 = passArrayF32ToWasm0(intent_head_b, wasm.__wbindgen_export_1);
    const len22 = WASM_VECTOR_LEN;
    const ptr23 = passArrayF32ToWasm0(otp_cq_w, wasm.__wbindgen_export_1);
    const len23 = WASM_VECTOR_LEN;
    const ptr24 = passArrayF32ToWasm0(otp_cq_b, wasm.__wbindgen_export_1);
    const len24 = WASM_VECTOR_LEN;
    const ptr25 = passArrayF32ToWasm0(otp_sp_w, wasm.__wbindgen_export_1);
    const len25 = WASM_VECTOR_LEN;
    const ptr26 = passArrayF32ToWasm0(otp_sp_b, wasm.__wbindgen_export_1);
    const len26 = WASM_VECTOR_LEN;
    const ptr27 = passArrayF32ToWasm0(otp_si_w, wasm.__wbindgen_export_1);
    const len27 = WASM_VECTOR_LEN;
    const ptr28 = passArrayF32ToWasm0(otp_si_b, wasm.__wbindgen_export_1);
    const len28 = WASM_VECTOR_LEN;
    const ptr29 = passArrayF32ToWasm0(otp_sh_w, wasm.__wbindgen_export_1);
    const len29 = WASM_VECTOR_LEN;
    const ptr30 = passArrayF32ToWasm0(otp_sh_b, wasm.__wbindgen_export_1);
    const len30 = WASM_VECTOR_LEN;
    const ptr31 = passArrayF32ToWasm0(otp_np_w, wasm.__wbindgen_export_1);
    const len31 = WASM_VECTOR_LEN;
    const ptr32 = passArrayF32ToWasm0(otp_np_b, wasm.__wbindgen_export_1);
    const len32 = WASM_VECTOR_LEN;
    const ptr33 = passArrayF32ToWasm0(otp_ns_w, wasm.__wbindgen_export_1);
    const len33 = WASM_VECTOR_LEN;
    const ptr34 = passArrayF32ToWasm0(otp_ns_b, wasm.__wbindgen_export_1);
    const len34 = WASM_VECTOR_LEN;
    const ptr35 = passArrayF32ToWasm0(link_cq_w, wasm.__wbindgen_export_1);
    const len35 = WASM_VECTOR_LEN;
    const ptr36 = passArrayF32ToWasm0(link_cq_b, wasm.__wbindgen_export_1);
    const len36 = WASM_VECTOR_LEN;
    const ptr37 = passArrayF32ToWasm0(link_sp_w, wasm.__wbindgen_export_1);
    const len37 = WASM_VECTOR_LEN;
    const ptr38 = passArrayF32ToWasm0(link_sp_b, wasm.__wbindgen_export_1);
    const len38 = WASM_VECTOR_LEN;
    const ptr39 = passArrayF32ToWasm0(link_si_w, wasm.__wbindgen_export_1);
    const len39 = WASM_VECTOR_LEN;
    const ptr40 = passArrayF32ToWasm0(link_si_b, wasm.__wbindgen_export_1);
    const len40 = WASM_VECTOR_LEN;
    const ptr41 = passArrayF32ToWasm0(link_sh_w, wasm.__wbindgen_export_1);
    const len41 = WASM_VECTOR_LEN;
    const ptr42 = passArrayF32ToWasm0(link_sh_b, wasm.__wbindgen_export_1);
    const len42 = WASM_VECTOR_LEN;
    const ptr43 = passArrayF32ToWasm0(link_np_w, wasm.__wbindgen_export_1);
    const len43 = WASM_VECTOR_LEN;
    const ptr44 = passArrayF32ToWasm0(link_np_b, wasm.__wbindgen_export_1);
    const len44 = WASM_VECTOR_LEN;
    const ptr45 = passArrayF32ToWasm0(link_ns_w, wasm.__wbindgen_export_1);
    const len45 = WASM_VECTOR_LEN;
    const ptr46 = passArrayF32ToWasm0(link_ns_b, wasm.__wbindgen_export_1);
    const len46 = WASM_VECTOR_LEN;
    const ptr47 = passArrayF32ToWasm0(action_w1_w, wasm.__wbindgen_export_1);
    const len47 = WASM_VECTOR_LEN;
    const ptr48 = passArrayF32ToWasm0(action_w1_b, wasm.__wbindgen_export_1);
    const len48 = WASM_VECTOR_LEN;
    const ptr49 = passArrayF32ToWasm0(action_w2_w, wasm.__wbindgen_export_1);
    const len49 = WASM_VECTOR_LEN;
    const ptr50 = passArrayF32ToWasm0(action_w2_b, wasm.__wbindgen_export_1);
    const len50 = WASM_VECTOR_LEN;
    const ret = wasm.ghostnetwasmengine_new(
      temp_intent,
      temp_otp,
      temp_link,
      temp_action,
      ptr0,
      len0,
      ptr1,
      len1,
      ptr2,
      len2,
      ptr3,
      len3,
      ptr4,
      len4,
      ptr5,
      len5,
      ptr6,
      len6,
      ptr7,
      len7,
      ptr8,
      len8,
      ptr9,
      len9,
      ptr10,
      len10,
      ptr11,
      len11,
      ptr12,
      len12,
      ptr13,
      len13,
      ptr14,
      len14,
      ptr15,
      len15,
      ptr16,
      len16,
      ptr17,
      len17,
      ptr18,
      len18,
      ptr19,
      len19,
      ptr20,
      len20,
      ptr21,
      len21,
      ptr22,
      len22,
      ptr23,
      len23,
      ptr24,
      len24,
      ptr25,
      len25,
      ptr26,
      len26,
      ptr27,
      len27,
      ptr28,
      len28,
      ptr29,
      len29,
      ptr30,
      len30,
      ptr31,
      len31,
      ptr32,
      len32,
      ptr33,
      len33,
      ptr34,
      len34,
      ptr35,
      len35,
      ptr36,
      len36,
      ptr37,
      len37,
      ptr38,
      len38,
      ptr39,
      len39,
      ptr40,
      len40,
      ptr41,
      len41,
      ptr42,
      len42,
      ptr43,
      len43,
      ptr44,
      len44,
      ptr45,
      len45,
      ptr46,
      len46,
      ptr47,
      len47,
      ptr48,
      len48,
      ptr49,
      len49,
      ptr50,
      len50
    );
    this.__wbg_ptr = ret >>> 0;
    GhostNetWasmEngineFinalization.register(this, this.__wbg_ptr, this);
    return this;
  }
}

const NetworkResponseClassificationFinalization =
  typeof FinalizationRegistry === 'undefined'
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry((ptr) =>
        wasm.__wbg_networkresponseclassification_free(ptr >>> 0, 1)
      );

export class NetworkResponseClassification {
  static __wrap(ptr) {
    ptr = ptr >>> 0;
    const obj = Object.create(NetworkResponseClassification.prototype);
    obj.__wbg_ptr = ptr;
    NetworkResponseClassificationFinalization.register(obj, obj.__wbg_ptr, obj);
    return obj;
  }

  __destroy_into_raw() {
    const ptr = this.__wbg_ptr;
    this.__wbg_ptr = 0;
    NetworkResponseClassificationFinalization.unregister(this);
    return ptr;
  }

  free() {
    const ptr = this.__destroy_into_raw();
    wasm.__wbg_networkresponseclassification_free(ptr, 0);
  }
  /**
   * @returns {boolean}
   */
  get is_retryable() {
    const ret = wasm.__wbg_get_networkresponseclassification_is_retryable(this.__wbg_ptr);
    return ret !== 0;
  }
  /**
   * @param {boolean} arg0
   */
  set is_retryable(arg0) {
    wasm.__wbg_set_networkresponseclassification_is_retryable(this.__wbg_ptr, arg0);
  }
  /**
   * @returns {boolean}
   */
  get is_auth_failure() {
    const ret = wasm.__wbg_get_networkresponseclassification_is_auth_failure(this.__wbg_ptr);
    return ret !== 0;
  }
  /**
   * @param {boolean} arg0
   */
  set is_auth_failure(arg0) {
    wasm.__wbg_set_networkresponseclassification_is_auth_failure(this.__wbg_ptr, arg0);
  }
  /**
   * @returns {boolean}
   */
  get is_rate_limited() {
    const ret = wasm.__wbg_get_networkresponseclassification_is_rate_limited(this.__wbg_ptr);
    return ret !== 0;
  }
  /**
   * @param {boolean} arg0
   */
  set is_rate_limited(arg0) {
    wasm.__wbg_set_networkresponseclassification_is_rate_limited(this.__wbg_ptr, arg0);
  }
  /**
   * @returns {boolean}
   */
  get is_not_found() {
    const ret = wasm.__wbg_get_networkresponseclassification_is_not_found(this.__wbg_ptr);
    return ret !== 0;
  }
  /**
   * @param {boolean} arg0
   */
  set is_not_found(arg0) {
    wasm.__wbg_set_networkresponseclassification_is_not_found(this.__wbg_ptr, arg0);
  }
  /**
   * @returns {boolean}
   */
  get should_failover() {
    const ret = wasm.__wbg_get_antipatternmatch_is_rejected(this.__wbg_ptr);
    return ret !== 0;
  }
  /**
   * @param {boolean} arg0
   */
  set should_failover(arg0) {
    wasm.__wbg_set_antipatternmatch_is_rejected(this.__wbg_ptr, arg0);
  }
}

const PasswordStrengthResultFinalization =
  typeof FinalizationRegistry === 'undefined'
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry((ptr) => wasm.__wbg_passwordstrengthresult_free(ptr >>> 0, 1));

export class PasswordStrengthResult {
  static __wrap(ptr) {
    ptr = ptr >>> 0;
    const obj = Object.create(PasswordStrengthResult.prototype);
    obj.__wbg_ptr = ptr;
    PasswordStrengthResultFinalization.register(obj, obj.__wbg_ptr, obj);
    return obj;
  }

  __destroy_into_raw() {
    const ptr = this.__wbg_ptr;
    this.__wbg_ptr = 0;
    PasswordStrengthResultFinalization.unregister(this);
    return ptr;
  }

  free() {
    const ptr = this.__destroy_into_raw();
    wasm.__wbg_passwordstrengthresult_free(ptr, 0);
  }
  /**
   * @returns {number}
   */
  get entropy() {
    const ret = wasm.__wbg_get_passwordstrengthresult_entropy(this.__wbg_ptr);
    return ret;
  }
  /**
   * @param {number} arg0
   */
  set entropy(arg0) {
    wasm.__wbg_set_passwordstrengthresult_entropy(this.__wbg_ptr, arg0);
  }
  /**
   * @returns {number}
   */
  get score() {
    const ret = wasm.__wbg_get_passwordstrengthresult_score(this.__wbg_ptr);
    return ret;
  }
  /**
   * @param {number} arg0
   */
  set score(arg0) {
    wasm.__wbg_set_passwordstrengthresult_score(this.__wbg_ptr, arg0);
  }
  /**
   * @returns {boolean}
   */
  get is_strong() {
    const ret = wasm.__wbg_get_passwordstrengthresult_is_strong(this.__wbg_ptr);
    return ret !== 0;
  }
  /**
   * @param {boolean} arg0
   */
  set is_strong(arg0) {
    wasm.__wbg_set_passwordstrengthresult_is_strong(this.__wbg_ptr, arg0);
  }
}

const UrlVerificationResultFinalization =
  typeof FinalizationRegistry === 'undefined'
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry((ptr) => wasm.__wbg_urlverificationresult_free(ptr >>> 0, 1));

export class UrlVerificationResult {
  static __wrap(ptr) {
    ptr = ptr >>> 0;
    const obj = Object.create(UrlVerificationResult.prototype);
    obj.__wbg_ptr = ptr;
    UrlVerificationResultFinalization.register(obj, obj.__wbg_ptr, obj);
    return obj;
  }

  __destroy_into_raw() {
    const ptr = this.__wbg_ptr;
    this.__wbg_ptr = 0;
    UrlVerificationResultFinalization.unregister(this);
    return ptr;
  }

  free() {
    const ptr = this.__destroy_into_raw();
    wasm.__wbg_urlverificationresult_free(ptr, 0);
  }
  /**
   * @returns {boolean}
   */
  get is_valid() {
    const ret = wasm.__wbg_get_networkresponseclassification_is_retryable(this.__wbg_ptr);
    return ret !== 0;
  }
  /**
   * @param {boolean} arg0
   */
  set is_valid(arg0) {
    wasm.__wbg_set_networkresponseclassification_is_retryable(this.__wbg_ptr, arg0);
  }
  /**
   * @returns {boolean}
   */
  get is_secure_web() {
    const ret = wasm.__wbg_get_networkresponseclassification_is_auth_failure(this.__wbg_ptr);
    return ret !== 0;
  }
  /**
   * @param {boolean} arg0
   */
  set is_secure_web(arg0) {
    wasm.__wbg_set_networkresponseclassification_is_auth_failure(this.__wbg_ptr, arg0);
  }
  /**
   * @returns {boolean}
   */
  get is_auth_link() {
    const ret = wasm.__wbg_get_networkresponseclassification_is_rate_limited(this.__wbg_ptr);
    return ret !== 0;
  }
  /**
   * @param {boolean} arg0
   */
  set is_auth_link(arg0) {
    wasm.__wbg_set_networkresponseclassification_is_rate_limited(this.__wbg_ptr, arg0);
  }
}

async function __wbg_load(module, imports) {
  if (typeof Response === 'function' && module instanceof Response) {
    if (typeof WebAssembly.instantiateStreaming === 'function') {
      try {
        return await WebAssembly.instantiateStreaming(module, imports);
      } catch (e) {
        if (module.headers.get('Content-Type') != 'application/wasm') {
          console.warn(
            '`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n',
            e
          );
        } else {
          throw e;
        }
      }
    }

    const bytes = await module.arrayBuffer();
    return await WebAssembly.instantiate(bytes, imports);
  } else {
    const instance = await WebAssembly.instantiate(module, imports);

    if (instance instanceof WebAssembly.Instance) {
      return { instance, module };
    } else {
      return instance;
    }
  }
}

function __wbg_get_imports() {
  const imports = {};
  imports.wbg = {};
  imports.wbg.__wbindgen_copy_to_typed_array = function (arg0, arg1, arg2) {
    new Uint8Array(
      getObject(arg2).buffer,
      getObject(arg2).byteOffset,
      getObject(arg2).byteLength
    ).set(getArrayU8FromWasm0(arg0, arg1));
  };
  imports.wbg.__wbindgen_object_drop_ref = function (arg0) {
    takeObject(arg0);
  };
  imports.wbg.__wbindgen_throw = function (arg0, arg1) {
    throw new Error(getStringFromWasm0(arg0, arg1));
  };

  return imports;
}

function __wbg_init_memory(imports, memory) {}

function __wbg_finalize_init(instance, module) {
  wasm = instance.exports;
  __wbg_init.__wbindgen_wasm_module = module;
  cachedDataViewMemory0 = null;
  cachedFloat32ArrayMemory0 = null;
  cachedUint16ArrayMemory0 = null;
  cachedUint32ArrayMemory0 = null;
  cachedUint8ArrayMemory0 = null;

  return wasm;
}

function initSync(module) {
  if (wasm !== undefined) return wasm;

  if (typeof module !== 'undefined') {
    if (Object.getPrototypeOf(module) === Object.prototype) {
      ({ module } = module);
    } else {
      console.warn('using deprecated parameters for `initSync()`; pass a single object instead');
    }
  }

  const imports = __wbg_get_imports();

  __wbg_init_memory(imports);

  if (!(module instanceof WebAssembly.Module)) {
    module = new WebAssembly.Module(module);
  }

  const instance = new WebAssembly.Instance(module, imports);

  return __wbg_finalize_init(instance, module);
}

async function __wbg_init(module_or_path) {
  if (wasm !== undefined) return wasm;

  if (typeof module_or_path !== 'undefined') {
    if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
      ({ module_or_path } = module_or_path);
    } else {
      console.warn(
        'using deprecated parameters for the initialization function; pass a single object instead'
      );
    }
  }

  if (typeof module_or_path === 'undefined') {
    module_or_path =
      typeof chrome !== 'undefined' && chrome.runtime?.getURL
        ? chrome.runtime.getURL('ghostnet_core_bg.wasm')
        : 'ghostnet_core_bg.wasm';
  }
  const imports = __wbg_get_imports();

  if (
    typeof module_or_path === 'string' ||
    (typeof Request === 'function' && module_or_path instanceof Request) ||
    (typeof URL === 'function' && module_or_path instanceof URL)
  ) {
    module_or_path = fetch(module_or_path);
  }

  __wbg_init_memory(imports);

  const { instance, module } = await __wbg_load(await module_or_path, imports);

  return __wbg_finalize_init(instance, module);
}

export { initSync };
export default __wbg_init;
