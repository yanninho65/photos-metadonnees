"""Android app: the three face-api networks as ONNX files, run by FaceEngine.kt (ONNX Runtime) with the same results as
the page. python3 scripts/face-onnx.py [out dir]; needs onnx, numpy and node_modules. Weights stay 8-bit in the files,
turned back into floats when the model is loaded. Inputs: NCHW, RGB 0-255.
  det.onnx  [1,3,512,512] -> boxes [n,4] (top, left, bottom, right, 0-1), scores [n]
  lmk.onnx  [1,3,112,112] -> [1,136]      rec.onnx  [1,3,150,150] -> [1,128]"""
import json, os, sys
import numpy as np, onnx
from onnx import helper as H, numpy_helper as N, TensorProto as T
SRC = 'node_modules/@vladmandic/face-api/model/'
OUT = sys.argv[1] if len(sys.argv) > 1 else 'android/app/src/main/assets/faces'

class Net:
    def __init__(s, model):
        s.nodes, s.init, s.n, s.w = [], [], 0, {}
        raw = open(SRC + model + '.bin', 'rb').read(); at = 0
        for g in json.load(open(SRC + model + '-weights_manifest.json')):
            for w in g['weights']:
                q = w.get('quantization'); dt = np.dtype(q['dtype'] if q else w['dtype']); k = int(np.prod(w['shape'])) if w['shape'] else 1
                a = np.frombuffer(raw, dt, k, at).reshape(w['shape']); at += k * dt.itemsize
                s.w[w['name']] = (a, q['scale'] if q else 1.0, q['min'] if q else 0.0)
        assert at == len(raw), model
    def name(s): s.n += 1; return f't{s.n}'
    def const(s, a): k = s.name(); s.init.append(N.from_array(np.asarray(a), k)); return k
    def f(s, a): return s.const(np.asarray(a, np.float32))
    def op(s, kind, *i, **a): k = s.name(); s.nodes.append(H.make_node(kind, list(i), [k], **a)); return k
    def val(s, k): a, sc, mn = s.w[k]; return a.astype(np.float64) * sc + mn
    # A filter: 8-bit values, brought back by constants the runtime folds when it loads the model
    def filt(s, k, perm, mul=None):
        a, sc, mn = s.w[k]; a = np.transpose(a, perm)
        if a.dtype != np.uint8: w = s.f(a * sc + mn)
        else: w = s.op('Add', s.op('Mul', s.op('Cast', s.const(np.ascontiguousarray(a)), to=T.FLOAT), s.f(sc)), s.f(mn))
        return w if mul is None else s.op('Mul', w, s.f(np.reshape(mul, (-1, 1, 1, 1))))
    def conv(s, x, size, k, bias, stride=1, same=True, mul=None):
        kh = s.w[k][0].shape[0]; p, out = pads(size, kh, stride, same)
        return s.op('Conv', x, s.filt(k, (3, 2, 0, 1), mul), s.f(bias), kernel_shape=[kh, kh], strides=[stride] * 2, pads=p), out
    def dw(s, x, size, k, bias, stride=1, mul=None):
        a = s.w[k][0]; kh, c = a.shape[0], a.shape[2]; assert a.shape[3] == 1
        p, out = pads(size, kh, stride, True)
        b = [s.f(bias)] if bias is not None else []
        return s.op('Conv', x, s.filt(k, (2, 3, 0, 1), mul), *b, kernel_shape=[kh, kh], strides=[stride] * 2, pads=p, group=c), out
    def relu6(s, x): return s.op('Clip', x, s.f(0), s.f(6))
    def norm(s, x): return s.op('Div', s.op('Sub', x, s.f(np.reshape([122.782, 117.001, 104.298], (1, 3, 1, 1)))), s.f(255))
    def save(s, name, size, outs):
        g = H.make_graph([*s.nodes, *[H.make_node('Identity', [t], [o]) for o, t, _ in outs]], name, [H.make_tensor_value_info('x', T.FLOAT, [1, 3, size, size])],
            [H.make_tensor_value_info(o, T.FLOAT, sh) for o, _, sh in outs], s.init)
        m = H.make_model(g, opset_imports=[H.make_opsetid('', 17)], ir_version=8, producer_name='photos-metadonnees')
        onnx.checker.check_model(m); os.makedirs(OUT, exist_ok=True); onnx.save(m, f'{OUT}/{name}.onnx')
        print(f'{OUT}/{name}.onnx', os.path.getsize(f'{OUT}/{name}.onnx'))
def pads(size, k, st, same): # as TensorFlow: the odd pixel at the end
    if not same: return [0] * 4, (size - k) // st + 1
    out = -(-size // st); t = max(0, (out - 1) * st + k - size); a = t // 2
    return [a, a, t - a, t - a], out

def detector():
    s = Net('ssd_mobilenetv1_model')
    x, n = s.op('Sub', s.op('Div', 'x', s.f(127.5)), s.f(1)), 512
    def pw(x, n, pre, i, st=1):
        x, n = s.conv(x, n, f'{pre}/Conv2d_{i}_pointwise/weights', s.val(f'{pre}/Conv2d_{i}_pointwise/convolution_bn_offset'), st); return s.relu6(x), n
    x, n = pw(x, n, 'MobilenetV1', 0, 2)
    for i in range(1, 14):
        p = f'MobilenetV1/Conv2d_{i}_depthwise/'; b = p + 'BatchNorm/'
        k = s.val(b + 'gamma') / np.sqrt(s.val(b + 'moving_variance') + 0.0010000000474974513)
        x, n = s.dw(x, n, p + 'depthwise_weights', s.val(b + 'beta') - s.val(b + 'moving_mean') * k, 2 if i in (2, 4, 6, 12) else 1, k); x = s.relu6(x)
        x, n = pw(x, n, 'MobilenetV1', i)
        if i == 11: heads = [(x, n)]
    heads.append((x, n))
    for i in range(8):
        x, n = pw(x, n, 'Prediction', i, 1 + i % 2)
        if i % 2: heads.append((x, n))
    boxes, cls = [], []
    for i, (h, n) in enumerate(heads):
        for l, what, d in ((boxes, 'BoxEncodingPredictor', 4), (cls, 'ClassPredictor', 3)):
            p = f'Prediction/BoxPredictor_{i}/{what}/'
            y, _ = s.conv(h, n, p + 'weights', s.val(p + 'biases'))
            l.append(s.op('Reshape', s.op('Transpose', y, perm=[0, 2, 3, 1]), s.const(np.int64([-1, d]))))
    a = s.val('Output/extra_dim').reshape(-1, 4); sz = np.stack([a[:, 2] - a[:, 0], a[:, 3] - a[:, 1]], 1); ce = a[:, :2] + sz / 2
    e, c = s.op('Concat', *boxes, axis=0), s.op('Concat', *cls, axis=0)
    cut = lambda t, i, j: s.op('Slice', t, s.const(np.int64([i])), s.const(np.int64([j])), s.const(np.int64([1])))
    half = s.op('Mul', s.op('Exp', s.op('Div', cut(e, 2, 4), s.f(5))), s.f(sz / 2))
    mid = s.op('Add', s.op('Mul', s.op('Div', cut(e, 0, 2), s.f(10)), s.f(sz)), s.f(ce))
    s.save('det', 512, [('boxes', s.op('Concat', s.op('Sub', mid, half), s.op('Add', mid, half), axis=1), [None, 4]),
                        ('scores', s.op('Reshape', s.op('Sigmoid', cut(c, 1, 2)), s.const(np.int64([-1]))), [None])])

def landmarks():
    s = Net('face_landmark_68_model')
    x, n = s.norm('x'), 112
    def sep(x, n, p, st=1):
        x, n = s.dw(x, n, p + '/depthwise_filter', None, st); return s.conv(x, n, p + '/pointwise_filter', s.val(p + '/bias'))
    for d in range(4):
        p = f'dense{d}/conv'
        a, n = s.conv(x, n, p + '0/filters', s.val(p + '0/bias'), 2) if d == 0 else sep(x, n, p + '0', 2)
        a = s.op('Relu', a); tot = a
        for i in (1, 2, 3):
            b, _ = sep(tot if i == 1 else s.op('Relu', tot), n, p + str(i)); tot = s.op('Add', tot, b)
        x = s.op('Relu', tot)
    x = s.op('AveragePool', x, kernel_shape=[7, 7], strides=[2, 2])
    x = s.op('Reshape', s.op('Transpose', x, perm=[0, 2, 3, 1]), s.const(np.int64([1, -1])))
    s.save('lmk', 112, [('y', s.op('Add', s.op('MatMul', x, s.f(s.val('fc/weights'))), s.f(s.val('fc/bias'))), [1, 136])])

def descriptor():
    s = Net('face_recognition_model')
    def conv(x, n, p, st=1, same=True, relu=True):
        k, b = s.val(p + '/scale/weights'), s.val(p + '/scale/biases')
        x, n = s.conv(x, n, p + '/conv/filters', s.val(p + '/conv/bias') * k + b, st, same, k); return (s.op('Relu', x) if relu else x), n
    x, n = conv(s.norm('x'), 150, 'conv32_down', 2, False)
    x, n, ch = s.op('MaxPool', x, kernel_shape=[3, 3], strides=[2, 2]), (n - 3) // 2 + 1, 32
    for l in ('32_1 32_2 32_3 64_down 64_1 64_2 64_3 128_down 128_1 128_2 256_down 256_1 256_2 256_down_out').split():
        p = 'conv' + l; down = 'down' in l; c2 = s.w[p + '/conv2/conv/filters'][0].shape[3]
        y, m = conv(x, n, p + '/conv1', 2 if down else 1, not down); y, m = conv(y, m, p + '/conv2', relu=False)
        if down:
            x, n = s.op('AveragePool', x, kernel_shape=[2, 2], strides=[2, 2]), n // 2
            if m != n: assert n == m + 1; y = s.op('Pad', y, s.const(np.int64([0, 0, 0, 0, 0, 0, 1, 1])), s.f(0))
            if c2 != ch: assert c2 == 2 * ch; x = s.op('Pad', x, s.const(np.int64([0, 0, 0, 0, 0, ch, 0, 0])), s.f(0))
        x, ch = s.op('Relu', s.op('Add', x, y)), c2
    s.save('rec', 150, [('y', s.op('MatMul', s.op('ReduceMean', x, axes=[2, 3], keepdims=0), s.f(s.val('fc'))), [1, 128])])
detector(); landmarks(); descriptor()
