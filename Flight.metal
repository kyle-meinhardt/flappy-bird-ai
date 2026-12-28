#include <metal_stdlib>
using namespace metal;

// The upper 32 bits implement floor(random * 180) without float rounding.
inline int gapCenter(thread uint &rng) {
    rng += 0x6d2b79f5u;
    uint m = (rng ^ (rng >> 15)) * (rng | 1u);
    m ^= m + (m ^ (m >> 7)) * (m | 61u);
    return 132 + int(mulhi(m ^ (m >> 14), 180u));
}

// One independent flight per candidate and seed. The active gate changes
// after its trailing edge clears x=80. All coordinates are integral.
kernel void flights(device const uint *spec [[buffer(0)]],
                    device const float *params [[buffer(1)]],
                    device const uint *seeds [[buffer(2)]],
                    device uint *output [[buffer(3)]],
                    uint id [[thread_position_in_grid]]) {
    uint model = id / spec[0], rng = seeds[id % spec[0]];
    device uint *result = output + id * spec[1];
    device const float *weights = params + model * spec[2];
    const float tolerance = weights[0];
    const uint depth = spec[3], inputs = spec[4];
    int center = gapCenter(rng), next = gapCenter(rng);
    int x = 550, y = 246;
    float velocity = 0;
    uint gates = 0, checks = 0, outcome = 0, ticks = 0;
    for (; ticks < 78683u; ) {
        float features[7] = {float(y-190)/200.f, velocity/8.f, float(x-80)/288.f,
                             float(y+10-center)/48.f, float(next-center)/48.f,
                             // Four-bit codes use exact pixel thresholds before normalization.
                             float(int(x-80 >= 17) + int(x-80 >= 25)),
                             float(int(y+10-center >= 10) + int(y+10-center >= 29) + int(y+10-center >= 37))};
        float a[16], b[16];
        for (uint i=0; i<inputs; ++i) a[i] = features[spec[5+i]];
        uint k = 1, count = inputs;
        for (uint layer=0; layer<depth; ++layer) {
            uint size = spec[10+layer];
            for (uint j=0; j<size; ++j) {
                float v = weights[k++];
                for (uint i=0; i<count; ++i) v += a[i]*weights[k++];
                b[j] = precise::tanh(v);
            }
            count = size;
            for (uint j=0; j<count; ++j) a[j] = b[j];
        }
        float score = weights[k++];
        for (uint i=0; i<count; ++i) score += a[i]*weights[k++];
        bool flap = score > 0;
        if (tolerance > 0 && !(abs(score) > tolerance)) {
            if (checks < 16) {
                device uint *check = result + 4 + checks*6;
                check[0] = as_type<uint>(y);
                check[1] = as_type<uint>(velocity);
                check[2] = as_type<uint>(x);
                check[3] = center;
                check[4] = next;
                check[5] = uint(flap);
            }
            ++checks;
        }
        if (spec[1] > 100) result[100+ticks] = uint(flap);
        if ((ticks == 0 || flap) && y >= 0) velocity = -5.f;
        ++ticks;
        x -= 2;
        velocity = min(8.f, velocity + 0.3f);
        y = int(float(y)+velocity);
        if (y >= 380) { outcome = 2; break; }
        if (x+52 < 80) {
            if (++gates == 1000) { outcome = 3; break; }
            x += 157;
            center = next;
            next = gapCenter(rng);
        } else if (x <= 100 && (y <= center-48 || y+20 >= center+48)) {
            outcome = 1;
            break;
        }
    }
    result[0] = gates;
    result[1] = ticks;
    result[2] = outcome;
    result[3] = checks;
}
