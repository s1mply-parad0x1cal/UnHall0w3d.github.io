export default {
  "version": 1,
  "source": "recorded",
  "model": "Qwen3.5-9B-idp-v2-v0.5.1.pdx",
  "modelSha256": "effb8ac224083f5ec8b6b809819232eaba09cc15f99c792af3c16b55619bc541",
  "engine": "Paradox Engine v0.8.2",
  "backend": "HIP gfx1030",
  "decode": "greedy, K=0, thinking disabled",
  "input": "Explain speculative decoding to a network engineer.",
  "system": "In about 85 words, explain how a small draft model proposes tokens and a larger target model verifies them in parallel. Describe what happens at the first rejected token. Use plain text. Avoid analogies.",
  "promptTokens": 68,
  "answer": "Speculative decoding accelerates generation by running a small draft model and a larger target model in parallel. The draft model predicts the next token sequence rapidly, while the target model simultaneously verifies these predictions. If the draft's output matches the target's, the token is accepted without re-computation. However, at the first rejected token where the draft diverges from the target, the system discards the speculative path. The target model then generates the correct token, and the process continues, effectively reducing latency by amortizing the cost of verification across accepted tokens.",
  "tokens": [
    {
      "id": 8068,
      "t": 91.422,
      "bits": 2.142744
    },
    {
      "id": 21473,
      "t": 104.669,
      "bits": 0.000353
    },
    {
      "id": 45543,
      "t": 118.222,
      "bits": 0.003397
    },
    {
      "id": 13771,
      "t": 131.604,
      "bits": 0.4643
    },
    {
      "id": 942,
      "t": 144.949,
      "bits": 0.010334
    },
    {
      "id": 9191,
      "t": 158.276,
      "bits": 1.277056
    },
    {
      "id": 539,
      "t": 171.73,
      "bits": 0.12178
    },
    {
      "id": 4162,
      "t": 185.147,
      "bits": 0.880374
    },
    {
      "id": 264,
      "t": 198.608,
      "bits": 0.636521
    },
    {
      "id": 2526,
      "t": 211.861,
      "bits": 0.729921
    },
    {
      "id": 9665,
      "t": 225.233,
      "bits": 0.388709
    },
    {
      "id": 1558,
      "t": 238.609,
      "bits": 0.01407
    },
    {
      "id": 321,
      "t": 252.037,
      "bits": 0.881703
    },
    {
      "id": 264,
      "t": 265.253,
      "bits": 0.176949
    },
    {
      "id": 7875,
      "t": 278.612,
      "bits": 0.905138
    },
    {
      "id": 2100,
      "t": 291.994,
      "bits": 0.006629
    },
    {
      "id": 1558,
      "t": 305.358,
      "bits": 0.000908
    },
    {
      "id": 303,
      "t": 318.584,
      "bits": 0.611379
    },
    {
      "id": 14835,
      "t": 331.827,
      "bits": 0.017078
    },
    {
      "id": 13,
      "t": 345.196,
      "bits": 1.022938
    },
    {
      "id": 561,
      "t": 358.591,
      "bits": 0.589742
    },
    {
      "id": 9665,
      "t": 372.101,
      "bits": 0.13286
    },
    {
      "id": 1558,
      "t": 385.314,
      "bits": 1.044785
    },
    {
      "id": 54004,
      "t": 398.727,
      "bits": 2.27265
    },
    {
      "id": 279,
      "t": 412.098,
      "bits": 2.970498
    },
    {
      "id": 1727,
      "t": 425.506,
      "bits": 0.478497
    },
    {
      "id": 3817,
      "t": 438.889,
      "bits": 1.346683
    },
    {
      "id": 8240,
      "t": 452.098,
      "bits": 1.367186
    },
    {
      "id": 17958,
      "t": 465.519,
      "bits": 2.641609
    },
    {
      "id": 11,
      "t": 478.924,
      "bits": 1.099604
    },
    {
      "id": 1345,
      "t": 492.335,
      "bits": 0.142423
    },
    {
      "id": 279,
      "t": 505.553,
      "bits": 0.011878
    },
    {
      "id": 2100,
      "t": 518.932,
      "bits": 0.079932
    },
    {
      "id": 1558,
      "t": 532.273,
      "bits": 0.010276
    },
    {
      "id": 23540,
      "t": 545.674,
      "bits": 1.182976
    },
    {
      "id": 84828,
      "t": 558.869,
      "bits": 2.079546
    },
    {
      "id": 1439,
      "t": 572.095,
      "bits": 0.783851
    },
    {
      "id": 19292,
      "t": 585.452,
      "bits": 0.476472
    },
    {
      "id": 13,
      "t": 598.688,
      "bits": 1.392553
    },
    {
      "id": 1368,
      "t": 612.23,
      "bits": 1.610204
    },
    {
      "id": 279,
      "t": 625.458,
      "bits": 1.196821
    },
    {
      "id": 9665,
      "t": 638.731,
      "bits": 1.806271
    },
    {
      "id": 579,
      "t": 652.141,
      "bits": 1.393886
    },
    {
      "id": 2468,
      "t": 665.52,
      "bits": 2.161482
    },
    {
      "id": 8798,
      "t": 678.955,
      "bits": 0.289561
    },
    {
      "id": 279,
      "t": 692.215,
      "bits": 0.012052
    },
    {
      "id": 2100,
      "t": 705.579,
      "bits": 0.007598
    },
    {
      "id": 579,
      "t": 718.964,
      "bits": 1.099153
    },
    {
      "id": 11,
      "t": 732.385,
      "bits": 4.716426
    },
    {
      "id": 279,
      "t": 745.642,
      "bits": 2.026946
    },
    {
      "id": 3817,
      "t": 759.05,
      "bits": 1.409972
    },
    {
      "id": 369,
      "t": 772.48,
      "bits": 0.063293
    },
    {
      "id": 11330,
      "t": 785.695,
      "bits": 1.114298
    },
    {
      "id": 1973,
      "t": 799.051,
      "bits": 2.880798
    },
    {
      "id": 311,
      "t": 812.323,
      "bits": 2.546808
    },
    {
      "id": 11147,
      "t": 825.705,
      "bits": 1.07338
    },
    {
      "id": 12935,
      "t": 839.172,
      "bits": 0.114701
    },
    {
      "id": 13,
      "t": 852.555,
      "bits": 1.038508
    },
    {
      "id": 4213,
      "t": 865.804,
      "bits": 1.576992
    },
    {
      "id": 11,
      "t": 879.209,
      "bits": 0.000246
    },
    {
      "id": 506,
      "t": 892.457,
      "bits": 1.174149
    },
    {
      "id": 279,
      "t": 905.823,
      "bits": 0.000619
    },
    {
      "id": 1118,
      "t": 919.044,
      "bits": 0.019013
    },
    {
      "id": 17030,
      "t": 932.45,
      "bits": 1.688899
    },
    {
      "id": 3817,
      "t": 945.902,
      "bits": 0.002018
    },
    {
      "id": 1332,
      "t": 959.28,
      "bits": 1.015177
    },
    {
      "id": 279,
      "t": 972.52,
      "bits": 1.162586
    },
    {
      "id": 9665,
      "t": 985.888,
      "bits": 2.763113
    },
    {
      "id": 35140,
      "t": 999.12,
      "bits": 1.779864
    },
    {
      "id": 4050,
      "t": 1012.536,
      "bits": 0.005072
    },
    {
      "id": 494,
      "t": 1025.907,
      "bits": 0.683335
    },
    {
      "id": 279,
      "t": 1039.199,
      "bits": 0.007321
    },
    {
      "id": 2100,
      "t": 1052.545,
      "bits": 0.031161
    },
    {
      "id": 11,
      "t": 1065.947,
      "bits": 0.261838
    },
    {
      "id": 279,
      "t": 1079.394,
      "bits": 1.41557
    },
    {
      "id": 1785,
      "t": 1092.749,
      "bits": 3.212276
    },
    {
      "id": 2476,
      "t": 1106.187,
      "bits": 1.547784
    },
    {
      "id": 2271,
      "t": 1119.606,
      "bits": 0.001052
    },
    {
      "id": 279,
      "t": 1133.009,
      "bits": 0.891064
    },
    {
      "id": 63520,
      "t": 1146.402,
      "bits": 2.605419
    },
    {
      "id": 1752,
      "t": 1159.674,
      "bits": 2.408459
    },
    {
      "id": 13,
      "t": 1173.072,
      "bits": 2.248507
    },
    {
      "id": 561,
      "t": 1186.331,
      "bits": 1.914947
    },
    {
      "id": 2100,
      "t": 1199.667,
      "bits": 1.396344
    },
    {
      "id": 1558,
      "t": 1212.955,
      "bits": 0.090203
    },
    {
      "id": 1179,
      "t": 1226.368,
      "bits": 0.234692
    },
    {
      "id": 26023,
      "t": 1239.814,
      "bits": 2.325893
    },
    {
      "id": 279,
      "t": 1253.227,
      "bits": 1.147317
    },
    {
      "id": 4252,
      "t": 1266.495,
      "bits": 1.243683
    },
    {
      "id": 3817,
      "t": 1279.931,
      "bits": 0.803021
    },
    {
      "id": 11,
      "t": 1293.397,
      "bits": 3.876657
    },
    {
      "id": 321,
      "t": 1306.923,
      "bits": 1.530416
    },
    {
      "id": 279,
      "t": 1320.26,
      "bits": 1.792372
    },
    {
      "id": 1817,
      "t": 1333.737,
      "bits": 1.571206
    },
    {
      "id": 9257,
      "t": 1347.187,
      "bits": 3.077328
    },
    {
      "id": 11,
      "t": 1360.603,
      "bits": 2.293329
    },
    {
      "id": 13057,
      "t": 1374.116,
      "bits": 3.168594
    },
    {
      "id": 17191,
      "t": 1387.382,
      "bits": 2.839141
    },
    {
      "id": 37972,
      "t": 1400.78,
      "bits": 1.965855
    },
    {
      "id": 539,
      "t": 1414.226,
      "bits": 1.671493
    },
    {
      "id": 89079,
      "t": 1427.628,
      "bits": 3.609485
    },
    {
      "id": 4694,
      "t": 1440.845,
      "bits": 0.000782
    },
    {
      "id": 279,
      "t": 1454.275,
      "bits": 1.294577
    },
    {
      "id": 2695,
      "t": 1467.678,
      "bits": 1.988821
    },
    {
      "id": 314,
      "t": 1481.114,
      "bits": 0.176267
    },
    {
      "id": 22188,
      "t": 1494.338,
      "bits": 2.356597
    },
    {
      "id": 3808,
      "t": 1507.753,
      "bits": 0.697015
    },
    {
      "id": 11330,
      "t": 1521.014,
      "bits": 2.699413
    },
    {
      "id": 10885,
      "t": 1534.455,
      "bits": 0.8974
    },
    {
      "id": 13,
      "t": 1547.693,
      "bits": 0.160503
    }
  ]
};
