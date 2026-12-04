use wasm_bindgen::prelude::*;

const MAX_SEQ_LEN: usize = 48;
const D_MODEL: usize = 32;
const N_HEADS: usize = 4;
const D_HEAD: usize = 8;
const D_FFN: usize = 48;
const D_MORPH_EMB: usize = 16;
const D_SPAN_RAW: usize = 164;
const D_POINTER: usize = 24;
const D_LINK_RAW: usize = 112;
const D_ACTION_IN: usize = 116;
const N_INTENTS: usize = 8;
const N_ACTIONS: usize = 5;

const DIR_DECAY: [f32; 6] = [1.0, 0.55, 0.3025, 0.166375, 0.09150625, 0.050_328_437];
const DIR_SUMS: [f32; 7] = [0.0, 1.0, 1.55, 1.8525, 2.018875, 2.110_381_4, 2.160_709_6];

#[inline(always)]
fn gelu(x: f32) -> f32 {
    if x >= 3.0 {
        return x;
    }
    if x <= -3.0 {
        return 0.0;
    }
    let c = 0.797_884_6_f32;
    let inner = c * (x + 0.044715 * x * x * x);
    0.5 * x * (1.0 + inner.tanh())
}

#[inline(always)]
fn sigmoid(x: f32) -> f32 {
    if x >= 0.0 {
        1.0 / (1.0 + (-x).exp())
    } else {
        let z = x.exp();
        z / (1.0 + z)
    }
}

#[inline]
fn softmax_in_place(arr: &mut [f32], len: usize, temperature: f32) {
    let t = temperature.max(0.1);
    let mut max_v = f32::NEG_INFINITY;
    for &val in arr.iter().take(len) {
        let s = val / t;
        if s > max_v {
            max_v = s;
        }
    }
    let mut sum = 0.0_f32;
    for val in arr.iter_mut().take(len) {
        let e = (*val / t - max_v).exp();
        *val = e;
        sum += e;
    }
    let inv = if sum > 0.0 { 1.0 / sum } else { 1.0 };
    for val in arr.iter_mut().take(len) {
        *val *= inv;
    }
}

#[inline]
#[allow(clippy::too_many_arguments)]
fn rms_norm_residual_into(
    res_a: &[f32],
    res_a_off: usize,
    res_b: &[f32],
    res_b_off: usize,
    gamma: &[f32],
    out: &mut [f32],
    out_off: usize,
    dim: usize,
) {
    let mut sq = 0.0_f32;
    for d in 0..dim {
        let v = res_a[res_a_off + d] + res_b[res_b_off + d];
        out[out_off + d] = v;
        sq += v * v;
    }
    let inv_rms = 1.0 / (sq / (dim as f32) + 1e-5).sqrt();
    for d in 0..dim {
        let g = if d < gamma.len() { gamma[d] } else { 1.0 };
        out[out_off + d] = out[out_off + d] * inv_rms * g;
    }
}

struct Matrix {
    rows: usize,
    cols: usize,
    weights: Vec<f32>,
    bias: Vec<f32>,
}

impl Matrix {
    fn from_slices(rows: usize, cols: usize, weights: &[f32], bias: &[f32]) -> Self {
        Self {
            rows,
            cols,
            weights: weights.to_vec(),
            bias: bias.to_vec(),
        }
    }

    #[inline]
    fn batch_linear_into(&self, input: &[f32], out: &mut [f32], seq_len: usize, apply_gelu: bool) {
        let rows = self.rows;
        let cols = self.cols;
        let w = &self.weights;
        let b = &self.bias;
        let l4 = seq_len & !3;

        for r in 0..rows {
            let w_row = &w[r * cols..(r + 1) * cols];
            let br = if r < b.len() { b[r] } else { 0.0 };
            let mut t = 0;
            while t < l4 {
                let mut a0 = br;
                let mut a1 = br;
                let mut a2 = br;
                let mut a3 = br;
                let x0 = &input[t * cols..(t + 1) * cols];
                let x1 = &input[(t + 1) * cols..(t + 2) * cols];
                let x2 = &input[(t + 2) * cols..(t + 3) * cols];
                let x3 = &input[(t + 3) * cols..(t + 4) * cols];
                for c in 0..cols {
                    let wc = w_row[c];
                    a0 += wc * x0[c];
                    a1 += wc * x1[c];
                    a2 += wc * x2[c];
                    a3 += wc * x3[c];
                }
                if apply_gelu {
                    out[t * rows + r] = gelu(a0);
                    out[(t + 1) * rows + r] = gelu(a1);
                    out[(t + 2) * rows + r] = gelu(a2);
                    out[(t + 3) * rows + r] = gelu(a3);
                } else {
                    out[t * rows + r] = a0;
                    out[(t + 1) * rows + r] = a1;
                    out[(t + 2) * rows + r] = a2;
                    out[(t + 3) * rows + r] = a3;
                }
                t += 4;
            }
            while t < seq_len {
                let mut a = br;
                let x_row = &input[t * cols..(t + 1) * cols];
                for c in 0..cols {
                    a += w_row[c] * x_row[c];
                }
                out[t * rows + r] = if apply_gelu { gelu(a) } else { a };
                t += 1;
            }
        }
    }

    #[inline]
    fn linear_vec_into(
        &self,
        input: &[f32],
        input_off: usize,
        out: &mut [f32],
        out_off: usize,
        apply_gelu: bool,
    ) {
        let rows = self.rows;
        let cols = self.cols;
        let w = &self.weights;
        let b = &self.bias;
        let x = &input[input_off..input_off + cols];

        for r in 0..rows {
            let mut acc = if r < b.len() { b[r] } else { 0.0 };
            let w_row = &w[r * cols..(r + 1) * cols];
            for c in 0..cols {
                acc += w_row[c] * x[c];
            }
            out[out_off + r] = if apply_gelu { gelu(acc) } else { acc };
        }
    }
}

#[wasm_bindgen]
pub struct GhostNetWasmEngine {
    temp_intent: f32,
    temp_otp: f32,
    temp_link: f32,
    temp_action: f32,
    token_emb: Vec<f32>,
    zone_emb: Vec<f32>,
    code_char_emb: Vec<f32>,
    dw_k3: Vec<f32>,
    dw_k5_dil2: Vec<f32>,
    pw_glu: Matrix,
    norm1_gamma: Vec<f32>,
    qkv_proj: Matrix,
    rel_pos_bias: Vec<f32>,
    out_proj: Matrix,
    norm2_gamma: Vec<f32>,
    ffn_w1: Matrix,
    ffn_w2: Matrix,
    norm3_gamma: Vec<f32>,
    pool_proj: Matrix,
    intent_head: Matrix,
    otp_cross_query: Matrix,
    otp_span_proj: Matrix,
    otp_set_interact: Matrix,
    otp_score_head: Matrix,
    otp_null_proj: Matrix,
    otp_null_score: Matrix,
    link_cross_query: Matrix,
    link_span_proj: Matrix,
    link_set_interact: Matrix,
    link_score_head: Matrix,
    link_null_proj: Matrix,
    link_null_score: Matrix,
    action_w1: Matrix,
    action_w2: Matrix,

    // Pre-allocated scratch buffers (zero GC allocation on hot path)
    seq_len: usize,
    e: Vec<f32>,
    x1: Vec<f32>,
    qkv: Vec<f32>,
    a: Vec<f32>,
    h: Vec<f32>,
    conv_cat_seq: Vec<f32>,
    glu_raw_seq: Vec<f32>,
    attn_scores: Vec<f32>,
    attn_out_seq: Vec<f32>,
    ffn_hidden_seq: Vec<f32>,
    ffn_out_seq: Vec<f32>,
    pool_weights: Vec<f32>,
    z_doc: Vec<f32>,
    intent_logits: Vec<f32>,

    h_span: Vec<f32>,
    h_left: Vec<f32>,
    h_right: Vec<f32>,
    lr_pair: Vec<f32>,
    cross_q: Vec<f32>,
    cross_attn: Vec<f32>,
    h_ctx: Vec<f32>,
    morph_emb: Vec<f32>,
    otp_raw: Vec<f32>,
    link_raw: Vec<f32>,
    url_emb: Vec<f32>,
    otp_latents: Vec<f32>,
    otp_refined: Vec<f32>,
    link_latents: Vec<f32>,
    link_refined: Vec<f32>,
    otp_probs: Vec<f32>,
    link_probs: Vec<f32>,
    rival_buf: Vec<f32>,
    z_null: Vec<f32>,
    z_otp_win: Vec<f32>,
    z_link_win: Vec<f32>,
    action_in: Vec<f32>,
    action_h1: Vec<f32>,
    action_logits: Vec<f32>,
}

#[wasm_bindgen]
impl GhostNetWasmEngine {
    #[wasm_bindgen(constructor)]
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        temp_intent: f32,
        temp_otp: f32,
        temp_link: f32,
        temp_action: f32,
        token_emb: &[f32],
        zone_emb: &[f32],
        code_char_emb: &[f32],
        dw_k3: &[f32],
        dw_k5_dil2: &[f32],
        pw_glu_w: &[f32],
        pw_glu_b: &[f32],
        norm1_gamma: &[f32],
        qkv_proj_w: &[f32],
        qkv_proj_b: &[f32],
        rel_pos_bias: &[f32],
        out_proj_w: &[f32],
        out_proj_b: &[f32],
        norm2_gamma: &[f32],
        ffn_w1_w: &[f32],
        ffn_w1_b: &[f32],
        ffn_w2_w: &[f32],
        ffn_w2_b: &[f32],
        norm3_gamma: &[f32],
        pool_proj_w: &[f32],
        pool_proj_b: &[f32],
        intent_head_w: &[f32],
        intent_head_b: &[f32],
        otp_cq_w: &[f32],
        otp_cq_b: &[f32],
        otp_sp_w: &[f32],
        otp_sp_b: &[f32],
        otp_si_w: &[f32],
        otp_si_b: &[f32],
        otp_sh_w: &[f32],
        otp_sh_b: &[f32],
        otp_np_w: &[f32],
        otp_np_b: &[f32],
        otp_ns_w: &[f32],
        otp_ns_b: &[f32],
        link_cq_w: &[f32],
        link_cq_b: &[f32],
        link_sp_w: &[f32],
        link_sp_b: &[f32],
        link_si_w: &[f32],
        link_si_b: &[f32],
        link_sh_w: &[f32],
        link_sh_b: &[f32],
        link_np_w: &[f32],
        link_np_b: &[f32],
        link_ns_w: &[f32],
        link_ns_b: &[f32],
        action_w1_w: &[f32],
        action_w1_b: &[f32],
        action_w2_w: &[f32],
        action_w2_b: &[f32],
    ) -> Self {
        Self {
            temp_intent,
            temp_otp,
            temp_link,
            temp_action,
            token_emb: token_emb.to_vec(),
            zone_emb: zone_emb.to_vec(),
            code_char_emb: code_char_emb.to_vec(),
            dw_k3: dw_k3.to_vec(),
            dw_k5_dil2: dw_k5_dil2.to_vec(),
            pw_glu: Matrix::from_slices(D_MODEL * 2, D_MODEL * 2, pw_glu_w, pw_glu_b),
            norm1_gamma: norm1_gamma.to_vec(),
            qkv_proj: Matrix::from_slices(D_MODEL * 3, D_MODEL, qkv_proj_w, qkv_proj_b),
            rel_pos_bias: rel_pos_bias.to_vec(),
            out_proj: Matrix::from_slices(D_MODEL, D_MODEL, out_proj_w, out_proj_b),
            norm2_gamma: norm2_gamma.to_vec(),
            ffn_w1: Matrix::from_slices(D_FFN, D_MODEL, ffn_w1_w, ffn_w1_b),
            ffn_w2: Matrix::from_slices(D_MODEL, D_FFN, ffn_w2_w, ffn_w2_b),
            norm3_gamma: norm3_gamma.to_vec(),
            pool_proj: Matrix::from_slices(1, D_MODEL, pool_proj_w, pool_proj_b),
            intent_head: Matrix::from_slices(N_INTENTS, D_MODEL, intent_head_w, intent_head_b),
            otp_cross_query: Matrix::from_slices(D_MODEL, D_MODEL * 2, otp_cq_w, otp_cq_b),
            otp_span_proj: Matrix::from_slices(D_POINTER, D_SPAN_RAW, otp_sp_w, otp_sp_b),
            otp_set_interact: Matrix::from_slices(D_POINTER, D_POINTER, otp_si_w, otp_si_b),
            otp_score_head: Matrix::from_slices(1, D_POINTER, otp_sh_w, otp_sh_b),
            otp_null_proj: Matrix::from_slices(D_POINTER, D_MODEL, otp_np_w, otp_np_b),
            otp_null_score: Matrix::from_slices(1, D_POINTER, otp_ns_w, otp_ns_b),
            link_cross_query: Matrix::from_slices(D_MODEL, D_MODEL * 2, link_cq_w, link_cq_b),
            link_span_proj: Matrix::from_slices(D_POINTER, D_LINK_RAW, link_sp_w, link_sp_b),
            link_set_interact: Matrix::from_slices(D_POINTER, D_POINTER, link_si_w, link_si_b),
            link_score_head: Matrix::from_slices(1, D_POINTER, link_sh_w, link_sh_b),
            link_null_proj: Matrix::from_slices(D_POINTER, D_MODEL, link_np_w, link_np_b),
            link_null_score: Matrix::from_slices(1, D_POINTER, link_ns_w, link_ns_b),
            action_w1: Matrix::from_slices(D_MODEL, D_ACTION_IN, action_w1_w, action_w1_b),
            action_w2: Matrix::from_slices(N_ACTIONS, D_MODEL, action_w2_w, action_w2_b),

            seq_len: 0,
            e: vec![0.0; MAX_SEQ_LEN * D_MODEL],
            x1: vec![0.0; MAX_SEQ_LEN * D_MODEL],
            qkv: vec![0.0; MAX_SEQ_LEN * D_MODEL * 3],
            a: vec![0.0; MAX_SEQ_LEN * D_MODEL],
            h: vec![0.0; MAX_SEQ_LEN * D_MODEL],
            conv_cat_seq: vec![0.0; MAX_SEQ_LEN * D_MODEL * 2],
            glu_raw_seq: vec![0.0; MAX_SEQ_LEN * D_MODEL * 2],
            attn_scores: vec![0.0; MAX_SEQ_LEN],
            attn_out_seq: vec![0.0; MAX_SEQ_LEN * D_MODEL],
            ffn_hidden_seq: vec![0.0; MAX_SEQ_LEN * D_FFN],
            ffn_out_seq: vec![0.0; MAX_SEQ_LEN * D_MODEL],
            pool_weights: vec![0.0; MAX_SEQ_LEN],
            z_doc: vec![0.0; D_MODEL],
            intent_logits: vec![0.0; N_INTENTS],

            h_span: vec![0.0; D_MODEL],
            h_left: vec![0.0; D_MODEL],
            h_right: vec![0.0; D_MODEL],
            lr_pair: vec![0.0; D_MODEL * 2],
            cross_q: vec![0.0; D_MODEL],
            cross_attn: vec![0.0; MAX_SEQ_LEN],
            h_ctx: vec![0.0; D_MODEL],
            morph_emb: vec![0.0; D_MORPH_EMB],
            otp_raw: vec![0.0; D_SPAN_RAW],
            link_raw: vec![0.0; D_LINK_RAW],
            url_emb: vec![0.0; D_MODEL],
            otp_latents: vec![0.0; 16 * D_POINTER],
            otp_refined: vec![0.0; 16 * D_POINTER],
            link_latents: vec![0.0; 14 * D_POINTER],
            link_refined: vec![0.0; 14 * D_POINTER],
            otp_probs: vec![0.0; 17],
            link_probs: vec![0.0; 15],
            rival_buf: vec![0.0; D_POINTER],
            z_null: vec![0.0; D_POINTER],
            z_otp_win: vec![0.0; D_POINTER],
            z_link_win: vec![0.0; D_POINTER],
            action_in: vec![0.0; D_ACTION_IN],
            action_h1: vec![0.0; D_MODEL],
            action_logits: vec![0.0; N_ACTIONS],
        }
    }

    pub fn encode_and_intent(
        &mut self,
        vocab_ids: &[u16],
        char_ids: &[u16],
        zone_ids: &[u8],
        seq_len: usize,
        out_intent_probs: &mut [f32],
    ) {
        let l = seq_len
            .min(MAX_SEQ_LEN)
            .min(vocab_ids.len())
            .min(char_ids.len() / 3)
            .min(zone_ids.len());
        self.seq_len = l;
        self.z_otp_win.fill(0.0);
        self.z_link_win.fill(0.0);
        if out_intent_probs.len() < N_INTENTS {
            return;
        }
        if l == 0 {
            out_intent_probs[..N_INTENTS].fill(1.0 / (N_INTENTS as f32));
            return;
        }

        // 1. Token + Char 3-Gram + Zone Embedding Lookup
        let tok_w = &self.token_emb;
        let tok_rows = tok_w.len() / D_MODEL;
        let zone_rows = self.zone_emb.len() / D_MODEL;
        if tok_rows == 0 || zone_rows == 0 {
            out_intent_probs[..N_INTENTS].fill(1.0 / (N_INTENTS as f32));
            return;
        }
        for t in 0..l {
            let v_row = (vocab_ids[t] as usize).min(tok_rows - 1);
            let c0_row = (char_ids[t * 3] as usize).min(tok_rows - 1);
            let c1_row = (char_ids[t * 3 + 1] as usize).min(tok_rows - 1);
            let c2_row = (char_ids[t * 3 + 2] as usize).min(tok_rows - 1);
            let z_row = (zone_ids[t] as usize).min(zone_rows - 1);
            let v_off = v_row * D_MODEL;
            let c0_off = c0_row * D_MODEL;
            let c1_off = c1_row * D_MODEL;
            let c2_off = c2_row * D_MODEL;
            let z_off = z_row * D_MODEL;
            let out_off = t * D_MODEL;
            for d in 0..D_MODEL {
                let c_avg =
                    (tok_w[c0_off + d] + tok_w[c1_off + d] + tok_w[c2_off + d]) * (1.0 / 3.0);
                self.e[out_off + d] = tok_w[v_off + d] + c_avg + self.zone_emb[z_off + d];
            }
        }

        // 2. Bi-Directional Multi-Scale Depthwise Conv + Pointwise GLU
        self.conv_cat_seq[..l * D_MODEL * 2].fill(0.0);
        for t in 0..l {
            let c_off = t * D_MODEL * 2;
            for k in -1_isize..=1 {
                let pos = (t as isize) + k;
                if pos < 0 || pos >= (l as isize) {
                    continue;
                }
                let w_off = ((k + 1) as usize) * D_MODEL;
                if w_off + D_MODEL <= self.dw_k3.len() {
                    let e_off = (pos as usize) * D_MODEL;
                    for d in 0..D_MODEL {
                        self.conv_cat_seq[c_off + d] += self.dw_k3[w_off + d] * self.e[e_off + d];
                    }
                }
            }
            for k in 0..5_isize {
                let pos = (t as isize) + (k - 2) * 2;
                if pos < 0 || pos >= (l as isize) {
                    continue;
                }
                let w_off = (k as usize) * D_MODEL;
                if w_off + D_MODEL <= self.dw_k5_dil2.len() {
                    let e_off = (pos as usize) * D_MODEL;
                    let c2_off = c_off + D_MODEL;
                    for d in 0..D_MODEL {
                        self.conv_cat_seq[c2_off + d] +=
                            self.dw_k5_dil2[w_off + d] * self.e[e_off + d];
                    }
                }
            }
        }
        self.pw_glu
            .batch_linear_into(&self.conv_cat_seq, &mut self.glu_raw_seq, l, false);
        for t in 0..l {
            let mut sq = 0.0_f32;
            let x_off = t * D_MODEL;
            let g_off = t * D_MODEL * 2;
            for d in 0..D_MODEL {
                let v = self.e[x_off + d]
                    + self.glu_raw_seq[g_off + d] * sigmoid(self.glu_raw_seq[g_off + D_MODEL + d]);
                self.x1[x_off + d] = v;
                sq += v * v;
            }
            let inv_rms = 1.0 / (sq / (D_MODEL as f32) + 1e-5).sqrt();
            for d in 0..D_MODEL {
                let g = if d < self.norm1_gamma.len() {
                    self.norm1_gamma[d]
                } else {
                    1.0
                };
                self.x1[x_off + d] = self.x1[x_off + d] * inv_rms * g;
            }
        }

        // 3. 4-Head Self-Attention w/ Relative Position Bias + FFN
        self.qkv_proj
            .batch_linear_into(&self.x1, &mut self.qkv, l, false);
        let head_scale = 1.0 / (D_HEAD as f32).sqrt();
        self.attn_out_seq[..l * D_MODEL].fill(0.0);

        for t in 0..l {
            let t_qkv_off = t * D_MODEL * 3;
            let t_attn_off = t * D_MODEL;
            for h in 0..N_HEADS {
                let h_off = h * D_HEAD;
                let q_base = t_qkv_off + h_off;
                let q0 = self.qkv[q_base];
                let q1 = self.qkv[q_base + 1];
                let q2 = self.qkv[q_base + 2];
                let q3 = self.qkv[q_base + 3];
                let q4 = self.qkv[q_base + 4];
                let q5 = self.qkv[q_base + 5];
                let q6 = self.qkv[q_base + 6];
                let q7 = self.qkv[q_base + 7];
                let bias_base = h * 15;

                for s in 0..l {
                    let k_base = s * D_MODEL * 3 + D_MODEL + h_off;
                    let dot = q0 * self.qkv[k_base]
                        + q1 * self.qkv[k_base + 1]
                        + q2 * self.qkv[k_base + 2]
                        + q3 * self.qkv[k_base + 3]
                        + q4 * self.qkv[k_base + 4]
                        + q5 * self.qkv[k_base + 5]
                        + q6 * self.qkv[k_base + 6]
                        + q7 * self.qkv[k_base + 7];
                    let rel = ((s as isize) - (t as isize)).clamp(-7, 7) + 7;
                    self.attn_scores[s] =
                        dot * head_scale + self.rel_pos_bias[bias_base + (rel as usize)];
                }
                softmax_in_place(&mut self.attn_scores, l, 1.0);

                let mut o0 = 0.0_f32;
                let mut o1 = 0.0_f32;
                let mut o2 = 0.0_f32;
                let mut o3 = 0.0_f32;
                let mut o4 = 0.0_f32;
                let mut o5 = 0.0_f32;
                let mut o6 = 0.0_f32;
                let mut o7 = 0.0_f32;
                for s in 0..l {
                    let w = self.attn_scores[s];
                    let v_base = s * D_MODEL * 3 + D_MODEL * 2 + h_off;
                    o0 += w * self.qkv[v_base];
                    o1 += w * self.qkv[v_base + 1];
                    o2 += w * self.qkv[v_base + 2];
                    o3 += w * self.qkv[v_base + 3];
                    o4 += w * self.qkv[v_base + 4];
                    o5 += w * self.qkv[v_base + 5];
                    o6 += w * self.qkv[v_base + 6];
                    o7 += w * self.qkv[v_base + 7];
                }
                let out_head_off = t_attn_off + h_off;
                self.attn_out_seq[out_head_off] = o0;
                self.attn_out_seq[out_head_off + 1] = o1;
                self.attn_out_seq[out_head_off + 2] = o2;
                self.attn_out_seq[out_head_off + 3] = o3;
                self.attn_out_seq[out_head_off + 4] = o4;
                self.attn_out_seq[out_head_off + 5] = o5;
                self.attn_out_seq[out_head_off + 6] = o6;
                self.attn_out_seq[out_head_off + 7] = o7;
            }
        }

        self.out_proj
            .batch_linear_into(&self.attn_out_seq, &mut self.ffn_out_seq, l, false);
        for t in 0..l {
            let t_off = t * D_MODEL;
            rms_norm_residual_into(
                &self.x1,
                t_off,
                &self.ffn_out_seq,
                t_off,
                &self.norm2_gamma,
                &mut self.a,
                t_off,
                D_MODEL,
            );
        }

        self.ffn_w1
            .batch_linear_into(&self.a, &mut self.ffn_hidden_seq, l, true);
        self.ffn_w2
            .batch_linear_into(&self.ffn_hidden_seq, &mut self.ffn_out_seq, l, false);
        for t in 0..l {
            let t_off = t * D_MODEL;
            rms_norm_residual_into(
                &self.a,
                t_off,
                &self.ffn_out_seq,
                t_off,
                &self.norm3_gamma,
                &mut self.h,
                t_off,
                D_MODEL,
            );
        }

        // Attention Pooling + [CLS] -> Document Latent & Intent Probabilities
        let pool_bias = if !self.pool_proj.bias.is_empty() {
            self.pool_proj.bias[0]
        } else {
            0.0
        };
        for t in 0..l {
            let mut sc = pool_bias;
            let h_off = t * D_MODEL;
            for d in 0..D_MODEL {
                sc += self.pool_proj.weights[d] * self.h[h_off + d];
            }
            self.pool_weights[t] = sc;
        }
        softmax_in_place(&mut self.pool_weights, l, 1.0);
        self.z_doc.fill(0.0);
        for t in 0..l {
            let w = self.pool_weights[t];
            let h_off = t * D_MODEL;
            for d in 0..D_MODEL {
                self.z_doc[d] += 0.5 * w * self.h[h_off + d];
            }
        }
        for d in 0..D_MODEL {
            self.z_doc[d] += 0.5 * self.h[d];
        }

        self.intent_head
            .linear_vec_into(&self.z_doc, 0, &mut self.intent_logits, 0, false);
        softmax_in_place(&mut self.intent_logits, N_INTENTS, self.temp_intent);
        out_intent_probs[..N_INTENTS].copy_from_slice(&self.intent_logits[..N_INTENTS]);
    }

    fn pool_dir_windows(&mut self, pos_slice: &[u16]) {
        self.h_span.fill(0.0);
        self.h_left.fill(0.0);
        self.h_right.fill(0.0);
        let l = self.seq_len;
        let count = pos_slice.len().max(1) as f32;
        let inv_count = 1.0 / count;

        for &pos in pos_slice {
            let p = pos as usize;
            let p_off = p * D_MODEL;
            for d in 0..D_MODEL {
                self.h_span[d] += self.h[p_off + d] * inv_count;
            }
            let max_left = 6.min(p);
            if max_left > 0 {
                let inv_left_w = inv_count / DIR_SUMS[max_left];
                for dist in 1..=max_left {
                    let s = DIR_DECAY[dist - 1] * inv_left_w;
                    let off = (p - dist) * D_MODEL;
                    for d in 0..D_MODEL {
                        self.h_left[d] += self.h[off + d] * s;
                    }
                }
            }
            if l > p + 1 {
                let max_right = 6.min(l - 1 - p);
                if max_right > 0 {
                    let inv_right_w = inv_count / DIR_SUMS[max_right];
                    for dist in 1..=max_right {
                        let s = DIR_DECAY[dist - 1] * inv_right_w;
                        let off = (p + dist) * D_MODEL;
                        for d in 0..D_MODEL {
                            self.h_right[d] += self.h[off + d] * s;
                        }
                    }
                }
            }
        }
    }

    fn cross_attend_ctx(&mut self) {
        let l = self.seq_len;
        let scale = 1.0 / (D_MODEL as f32).sqrt();
        for t in 0..l {
            let mut dot = 0.0_f32;
            let off = t * D_MODEL;
            for d in 0..D_MODEL {
                dot += self.cross_q[d] * self.h[off + d];
            }
            self.cross_attn[t] = dot * scale;
        }
        softmax_in_place(&mut self.cross_attn, l, 1.0);
        self.h_ctx.fill(0.0);
        for t in 0..l {
            let w = self.cross_attn[t];
            let off = t * D_MODEL;
            for d in 0..D_MODEL {
                self.h_ctx[d] += w * self.h[off + d];
            }
        }
    }

    /// Runs Tower 2A (OTP Pointer).
    /// pos_flat: packed positions, pos_offsets: length k+1 slice of start offsets into pos_flat.
    /// morph_ids: k * 4 u16s, geoms: k * 20 f32s.
    /// Writes k+1 probabilities into out_probs.
    pub fn score_otp_candidates(
        &mut self,
        k: usize,
        pos_flat: &[u16],
        pos_offsets: &[u16],
        morph_ids: &[u16],
        geoms: &[f32],
        out_probs: &mut [f32],
    ) {
        self.z_otp_win.fill(0.0);
        let k = k
            .min(16)
            .min(pos_offsets.len().saturating_sub(1))
            .min(morph_ids.len() / 4)
            .min(geoms.len() / 20)
            .min(out_probs.len().saturating_sub(1));
        if k == 0 {
            if !out_probs.is_empty() {
                out_probs[0] = 1.0;
            }
            return;
        }
        let morph_rows = self.code_char_emb.len() / D_MORPH_EMB;
        for i in 0..k {
            let p_start = (pos_offsets[i] as usize).min(pos_flat.len());
            let p_end = (pos_offsets[i + 1] as usize).clamp(p_start, pos_flat.len());
            self.pool_dir_windows(&pos_flat[p_start..p_end]);

            self.lr_pair[..D_MODEL].copy_from_slice(&self.h_left);
            self.lr_pair[D_MODEL..D_MODEL * 2].copy_from_slice(&self.h_right);
            self.otp_cross_query
                .linear_vec_into(&self.lr_pair, 0, &mut self.cross_q, 0, false);
            self.cross_attend_ctx();

            if morph_rows > 0 {
                let m0 = (morph_ids[i * 4] as usize).min(morph_rows - 1) * D_MORPH_EMB;
                let m1 = (morph_ids[i * 4 + 1] as usize).min(morph_rows - 1) * D_MORPH_EMB;
                let m2 = (morph_ids[i * 4 + 2] as usize).min(morph_rows - 1) * D_MORPH_EMB;
                let m3 = (morph_ids[i * 4 + 3] as usize).min(morph_rows - 1) * D_MORPH_EMB;
                for d in 0..D_MORPH_EMB {
                    self.morph_emb[d] = (self.code_char_emb[m0 + d]
                        + self.code_char_emb[m1 + d]
                        + self.code_char_emb[m2 + d]
                        + self.code_char_emb[m3 + d])
                        * 0.25;
                }
            } else {
                self.morph_emb.fill(0.0);
            }

            self.otp_raw[..D_MODEL].copy_from_slice(&self.h_left);
            self.otp_raw[D_MODEL..D_MODEL * 2].copy_from_slice(&self.h_right);
            self.otp_raw[D_MODEL * 2..D_MODEL * 3].copy_from_slice(&self.h_span);
            self.otp_raw[D_MODEL * 3..D_MODEL * 4].copy_from_slice(&self.h_ctx);
            self.otp_raw[D_MODEL * 4..D_MODEL * 4 + D_MORPH_EMB].copy_from_slice(&self.morph_emb);
            self.otp_raw[D_MODEL * 4 + D_MORPH_EMB..D_SPAN_RAW]
                .copy_from_slice(&geoms[i * 20..(i + 1) * 20]);

            self.otp_span_proj.linear_vec_into(
                &self.otp_raw,
                0,
                &mut self.otp_latents,
                i * D_POINTER,
                true,
            );
        }

        let sh_bias = if !self.otp_score_head.bias.is_empty() {
            self.otp_score_head.bias[0]
        } else {
            0.0
        };
        for i in 0..k {
            let z_off = i * D_POINTER;
            if k > 1 {
                self.rival_buf.fill(f32::NEG_INFINITY);
                for j in 0..k {
                    if j == i {
                        continue;
                    }
                    let j_off = j * D_POINTER;
                    for d in 0..D_POINTER {
                        let v = self.otp_latents[j_off + d];
                        if v > self.rival_buf[d] {
                            self.rival_buf[d] = v;
                        }
                    }
                }
                for d in 0..D_POINTER {
                    self.rival_buf[d] = self.otp_latents[z_off + d] - self.rival_buf[d];
                }
                self.otp_set_interact.linear_vec_into(
                    &self.rival_buf,
                    0,
                    &mut self.otp_refined,
                    z_off,
                    true,
                );
                for d in 0..D_POINTER {
                    self.otp_refined[z_off + d] += self.otp_latents[z_off + d];
                }
            } else {
                for d in 0..D_POINTER {
                    self.otp_refined[z_off + d] = self.otp_latents[z_off + d];
                }
            }

            let mut sc = sh_bias;
            for d in 0..D_POINTER {
                sc += self.otp_score_head.weights[d] * self.otp_refined[z_off + d];
            }
            self.otp_probs[i] = sc;
        }

        self.otp_null_proj
            .linear_vec_into(&self.z_doc, 0, &mut self.z_null, 0, true);
        let ns_bias = if !self.otp_null_score.bias.is_empty() {
            self.otp_null_score.bias[0]
        } else {
            0.0
        };
        let mut null_logit = ns_bias;
        for d in 0..D_POINTER {
            null_logit += self.otp_null_score.weights[d] * self.z_null[d];
        }
        self.otp_probs[k] = null_logit;

        softmax_in_place(&mut self.otp_probs, k + 1, self.temp_otp);

        for i in 0..k {
            let p = self.otp_probs[i];
            let z_off = i * D_POINTER;
            for d in 0..D_POINTER {
                self.z_otp_win[d] += p * self.otp_refined[z_off + d];
            }
        }
        out_probs[..k + 1].copy_from_slice(&self.otp_probs[..k + 1]);
    }

    /// Runs Tower 2B (Link Pointer).
    /// url_toks_flat: packed (vocabId, c0, c1, c2) quadruples, url_tok_offsets: length m+1 slice (in quadruples).
    /// geoms: m * 16 f32s.
    #[allow(clippy::too_many_arguments)]
    pub fn score_link_candidates(
        &mut self,
        m: usize,
        pos_flat: &[u16],
        pos_offsets: &[u16],
        url_toks_flat: &[u16],
        url_tok_offsets: &[u16],
        geoms: &[f32],
        out_probs: &mut [f32],
    ) {
        self.z_link_win.fill(0.0);
        let m = m
            .min(14)
            .min(pos_offsets.len().saturating_sub(1))
            .min(url_tok_offsets.len().saturating_sub(1))
            .min(geoms.len() / 16)
            .min(out_probs.len().saturating_sub(1));
        if m == 0 {
            if !out_probs.is_empty() {
                out_probs[0] = 1.0;
            }
            return;
        }
        let tok_rows = self.token_emb.len() / D_MODEL;
        for j in 0..m {
            let p_start = (pos_offsets[j] as usize).min(pos_flat.len());
            let p_end = (pos_offsets[j + 1] as usize).clamp(p_start, pos_flat.len());
            self.pool_dir_windows(&pos_flat[p_start..p_end]);

            self.url_emb.fill(0.0);
            let max_u_toks = url_toks_flat.len() / 4;
            let u_start = (url_tok_offsets[j] as usize).min(max_u_toks);
            let u_end = (url_tok_offsets[j + 1] as usize).clamp(u_start, max_u_toks);
            let u_cnt = u_end - u_start;
            if u_cnt > 0 && tok_rows > 0 {
                let inv = 1.0 / (u_cnt as f32);
                for u_idx in u_start..u_end {
                    let base = u_idx * 4;
                    let v_o = (url_toks_flat[base] as usize).min(tok_rows - 1) * D_MODEL;
                    let c0_o = (url_toks_flat[base + 1] as usize).min(tok_rows - 1) * D_MODEL;
                    let c1_o = (url_toks_flat[base + 2] as usize).min(tok_rows - 1) * D_MODEL;
                    let c2_o = (url_toks_flat[base + 3] as usize).min(tok_rows - 1) * D_MODEL;
                    for d in 0..D_MODEL {
                        let emb = self.token_emb[v_o + d]
                            + (self.token_emb[c0_o + d]
                                + self.token_emb[c1_o + d]
                                + self.token_emb[c2_o + d])
                                * (1.0 / 3.0);
                        self.url_emb[d] += emb * inv;
                    }
                }
            }

            self.lr_pair[..D_MODEL].copy_from_slice(&self.h_span);
            self.lr_pair[D_MODEL..D_MODEL * 2].copy_from_slice(&self.url_emb);
            self.link_cross_query
                .linear_vec_into(&self.lr_pair, 0, &mut self.cross_q, 0, false);
            self.cross_attend_ctx();

            self.link_raw[..D_MODEL].copy_from_slice(&self.h_span);
            self.link_raw[D_MODEL..D_MODEL * 2].copy_from_slice(&self.url_emb);
            self.link_raw[D_MODEL * 2..D_MODEL * 3].copy_from_slice(&self.h_ctx);
            self.link_raw[D_MODEL * 3..D_LINK_RAW].copy_from_slice(&geoms[j * 16..(j + 1) * 16]);

            self.link_span_proj.linear_vec_into(
                &self.link_raw,
                0,
                &mut self.link_latents,
                j * D_POINTER,
                true,
            );
        }

        let sh_bias = if !self.link_score_head.bias.is_empty() {
            self.link_score_head.bias[0]
        } else {
            0.0
        };
        for j in 0..m {
            let z_off = j * D_POINTER;
            if m > 1 {
                self.rival_buf.fill(f32::NEG_INFINITY);
                for k in 0..m {
                    if k == j {
                        continue;
                    }
                    let k_off = k * D_POINTER;
                    for d in 0..D_POINTER {
                        let v = self.link_latents[k_off + d];
                        if v > self.rival_buf[d] {
                            self.rival_buf[d] = v;
                        }
                    }
                }
                for d in 0..D_POINTER {
                    self.rival_buf[d] = self.link_latents[z_off + d] - self.rival_buf[d];
                }
                self.link_set_interact.linear_vec_into(
                    &self.rival_buf,
                    0,
                    &mut self.link_refined,
                    z_off,
                    true,
                );
                for d in 0..D_POINTER {
                    self.link_refined[z_off + d] += self.link_latents[z_off + d];
                }
            } else {
                for d in 0..D_POINTER {
                    self.link_refined[z_off + d] = self.link_latents[z_off + d];
                }
            }

            let mut sc = sh_bias;
            for d in 0..D_POINTER {
                sc += self.link_score_head.weights[d] * self.link_refined[z_off + d];
            }
            self.link_probs[j] = sc;
        }

        self.link_null_proj
            .linear_vec_into(&self.z_doc, 0, &mut self.z_null, 0, true);
        let ns_bias = if !self.link_null_score.bias.is_empty() {
            self.link_null_score.bias[0]
        } else {
            0.0
        };
        let mut null_logit = ns_bias;
        for d in 0..D_POINTER {
            null_logit += self.link_null_score.weights[d] * self.z_null[d];
        }
        self.link_probs[m] = null_logit;

        softmax_in_place(&mut self.link_probs, m + 1, self.temp_link);

        for j in 0..m {
            let p = self.link_probs[j];
            let z_off = j * D_POINTER;
            for d in 0..D_POINTER {
                self.z_link_win[d] += p * self.link_refined[z_off + d];
            }
        }
        out_probs[..m + 1].copy_from_slice(&self.link_probs[..m + 1]);
    }

    /// Runs Tower 3 (Cross-Modal Latent Action Reasoner).
    /// meta: up to 28-element f32 slice (zero-padded if shorter).
    pub fn score_action(&mut self, meta: &[f32], out_action_probs: &mut [f32]) {
        if out_action_probs.len() < N_ACTIONS {
            return;
        }
        self.action_in[..D_MODEL].copy_from_slice(&self.z_doc);
        self.action_in[D_MODEL..D_MODEL + N_INTENTS].copy_from_slice(&self.intent_logits);
        self.action_in[D_MODEL + N_INTENTS..D_MODEL + N_INTENTS + D_POINTER]
            .copy_from_slice(&self.z_otp_win);
        self.action_in[D_MODEL + N_INTENTS + D_POINTER..D_MODEL + N_INTENTS + D_POINTER * 2]
            .copy_from_slice(&self.z_link_win);
        let meta_base = D_MODEL + N_INTENTS + D_POINTER * 2;
        let meta_copy = meta.len().min(28);
        self.action_in[meta_base..D_ACTION_IN].fill(0.0);
        self.action_in[meta_base..meta_base + meta_copy].copy_from_slice(&meta[..meta_copy]);

        self.action_w1
            .linear_vec_into(&self.action_in, 0, &mut self.action_h1, 0, true);
        self.action_w2
            .linear_vec_into(&self.action_h1, 0, &mut self.action_logits, 0, false);
        softmax_in_place(&mut self.action_logits, N_ACTIONS, self.temp_action);
        out_action_probs[..N_ACTIONS].copy_from_slice(&self.action_logits[..N_ACTIONS]);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn build_dummy_engine() -> GhostNetWasmEngine {
        let zeros = |n: usize| vec![0.0_f32; n];
        let ones = |n: usize| vec![1.0_f32; n];
        GhostNetWasmEngine::new(
            1.0,
            1.0,
            1.0,
            1.0,
            &zeros(4 * D_MODEL),
            &zeros(8 * D_MODEL),
            &zeros(4 * D_MORPH_EMB),
            &zeros(3 * D_MODEL),
            &zeros(5 * D_MODEL),
            &zeros(D_MODEL * 2 * D_MODEL * 2),
            &zeros(D_MODEL * 2),
            &ones(D_MODEL),
            &zeros(D_MODEL * 3 * D_MODEL),
            &zeros(D_MODEL * 3),
            &zeros(N_HEADS * 15),
            &zeros(D_MODEL * D_MODEL),
            &zeros(D_MODEL),
            &ones(D_MODEL),
            &zeros(D_FFN * D_MODEL),
            &zeros(D_FFN),
            &zeros(D_MODEL * D_FFN),
            &zeros(D_MODEL),
            &ones(D_MODEL),
            &zeros(D_MODEL),
            &zeros(1),
            &zeros(N_INTENTS * D_MODEL),
            &zeros(N_INTENTS),
            &zeros(D_MODEL * D_MODEL * 2),
            &zeros(D_MODEL),
            &zeros(D_POINTER * D_SPAN_RAW),
            &zeros(D_POINTER),
            &zeros(D_POINTER * D_POINTER),
            &zeros(D_POINTER),
            &zeros(D_POINTER),
            &zeros(1),
            &zeros(D_POINTER * D_MODEL),
            &zeros(D_POINTER),
            &zeros(D_POINTER),
            &zeros(1),
            &zeros(D_MODEL * D_MODEL * 2),
            &zeros(D_MODEL),
            &zeros(D_POINTER * D_LINK_RAW),
            &zeros(D_POINTER),
            &zeros(D_POINTER * D_POINTER),
            &zeros(D_POINTER),
            &zeros(D_POINTER),
            &zeros(1),
            &zeros(D_POINTER * D_MODEL),
            &zeros(D_POINTER),
            &zeros(D_POINTER),
            &zeros(1),
            &zeros(D_MODEL * D_ACTION_IN),
            &zeros(D_MODEL),
            &zeros(N_ACTIONS * D_MODEL),
            &zeros(N_ACTIONS),
        )
    }

    #[test]
    fn encode_and_intent_produces_normalized_distribution() {
        let mut engine = build_dummy_engine();
        let mut probs = [0.0_f32; N_INTENTS];
        engine.encode_and_intent(&[1, 2, 3], &[0; 9], &[0, 1, 2], 3, &mut probs);
        let sum: f32 = probs.iter().sum();
        assert!((sum - 1.0).abs() < 1e-4);
    }

    #[test]
    fn zero_candidates_assigns_full_null_probability_and_clamps_meta() {
        let mut engine = build_dummy_engine();
        let mut otp_probs = [0.0_f32; 2];
        engine.score_otp_candidates(0, &[], &[0], &[], &[], &mut otp_probs);
        assert_eq!(otp_probs[0], 1.0);

        let mut link_probs = [0.0_f32; 2];
        engine.score_link_candidates(0, &[], &[0], &[], &[0], &[], &mut link_probs);
        assert_eq!(link_probs[0], 1.0);

        let mut action_probs = [0.0_f32; N_ACTIONS];
        engine.score_action(&[0.5, 1.0], &mut action_probs);
        let sum: f32 = action_probs.iter().sum();
        assert!((sum - 1.0).abs() < 1e-4);
    }
}
