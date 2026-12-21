// Only worn pieces belong in the built-in look. Every editor gets a fresh draft.
export function createSullyProject(){
  return {
    "format": "sully-vector-studio",
    "version": 18,
    "eyesOverHair": true,
    "rearHairLight": true,
    "figure": {
      "body": "01",
      "symmetry": true,
      "clothes": {
        "back": "cloth-79",
        "coat": [
          "cloth-254",
          "cloth-265"
        ],
        "sleeve": "cloth-255",
        "bow": "cloth-256",
        "bottom": "cloth-197",
        "sock": "cloth-19",
        "shoe": "cloth-22",
        "headwear": "cloth-119"
      },
      "edits": {
        "01:torso": {
          "color": "#ffe8dc"
        },
        "01:legL": {
          "color": "#ffe8dc"
        },
        "01:legR": {
          "color": "#ffe8dc"
        },
        "01:armL": {
          "color": "#ffe8dc"
        },
        "01:armR": {
          "color": "#ffe8dc"
        },
        "01:neck": {
          "color": "#ffe8dc"
        },
        "01:head": {
          "color": "#ffe8dc"
        },
        "cloth-119:whole": {
          "regionColors": {
            "tone-1": "#c6c4ca"
          },
          "color": "#29262d",
          "waves": [
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0
          ],
          "outlineVersion": 3
        },
        "cloth-79:whole": {
          "color": "#2a2630"
        },
        "cloth-254:whole": {
          "unifiedRegions": false,
          "color": "#252538"
        },
        "cloth-255:left": {
          "unifiedRegions": false,
          "color": "#252538"
        },
        "cloth-255:right": {
          "unifiedRegions": false,
          "color": "#252538"
        },
        "cloth-256:whole": {
          "unifiedRegions": false,
          "color": "#fff7ee"
        },
        "cloth-197:left": {
          "color": "#30314a"
        },
        "cloth-197:right": {
          "color": "#30314a"
        },
        "cloth-19:left": {
          "color": "#30314a"
        },
        "cloth-19:right": {
          "color": "#30314a"
        },
        "cloth-22:left": {
          "color": "#231f32"
        },
        "cloth-22:right": {
          "color": "#231f32"
        }
      },
      "trims": [],
      "combinations": []
    },
    "hairColor": "#302e32",
    "hairPieceColors": false,
    "hairOutlines": {},
    "groupOutlines": {},
    "outlineStyles": {},
    "hairHighlights": false,
    "hairShineStyle": "band",
    "mouthStyle": "mouth_01",
    "nose": {
      "style": "none",
      "x": 0,
      "y": 0,
      "color": "#c5a79d"
    },
    "hairGradient": "flat",
    "selected": {
      "fronthair": "fronthair_sully",
      "earhair": "earhair_sully",
      "back1": "back1_sully",
      "back2": "back2_03",
      "eyes": "eyes_sully",
      "skin": "skin_01"
    },
    "edits": {
      "back2_03": {
        "whole": {
          "contour": [
            [
              0,
              0
            ],
            [
              0,
              0
            ],
            [
              0,
              0
            ],
            [
              0,
              -9.84753159740103
            ]
          ]
        }
      },
      "fronthair_sully": {
        "whole": {
          "contour": [
            [
              0,
              0
            ],
            [
              9.007349640942792,
              -2.297278953392322
            ],
            [
              -9.007349640942792,
              -2.297278953392322
            ],
            [
              0,
              2.1393922452892866
            ]
          ]
        }
      },
      "earhair_sully": {
        "left": {
          "pairedWith": "right"
        },
        "right": {
          "pairedWith": "left"
        }
      },
      "back1_sully": {
        "whole": {
          "contourNodes": [
            {
              "id": "p1",
              "ring": 0,
              "at": 0.22133597323910814,
              "dx": 3.5673707369340946,
              "dy": -1.7420133340227721
            },
            {
              "id": "p2",
              "ring": 0,
              "at": 0.7791654513570395,
              "dx": -3.5673707369340946,
              "dy": -1.7420133340227721
            },
            {
              "id": "p3",
              "ring": 0,
              "at": 0.49930958927211644,
              "dx": 0,
              "dy": 0
            },
            {
              "id": "n3",
              "ring": 0,
              "at": 0.35816581234522904,
              "dx": -5.3233746733242775,
              "dy": 8.696708801636964,
              "mirror": "n4"
            },
            {
              "id": "n4",
              "ring": 0,
              "at": 0.6423165185337353,
              "dx": 5.311807586308976,
              "dy": 8.691060378385679,
              "mirror": "n3"
            },
            {
              "id": "n1",
              "ring": 0,
              "at": 0.0473469836604546,
              "dx": -2.642725459662789,
              "dy": 2.825370193151059,
              "mirror": "n2"
            },
            {
              "id": "n2",
              "ring": 0,
              "at": 0.9530408299381803,
              "dx": 2.6408922639707955,
              "dy": 2.825370193151059,
              "mirror": "n1"
            },
            {
              "id": "n5",
              "ring": 0,
              "at": 0.0027799431191948072,
              "dx": -0.3376850027388376,
              "dy": -0.9267056607753403,
              "mirror": "n6"
            },
            {
              "id": "n6",
              "ring": 0,
              "at": 0.9976925836357455,
              "dx": 0.3412733269766757,
              "dy": -0.9267056607753403,
              "mirror": "n5"
            }
          ],
          "y": 6.11,
          "width": 98
        },
        "tuft": {
          "x": 1.67,
          "y": 9.87
        }
      },
      "eyes_sully": {
        "left-white": {
          "margin": -8,
          "flank": -27,
          "softThroughHair": true
        },
        "right-white": {
          "margin": -8,
          "flank": -27,
          "softThroughHair": true
        },
        "left-iris": {
          "shine": "sully",
          "width": 87
        },
        "left-upper": {
          "contourNodes": [
            {
              "id": "p0",
              "ring": 0,
              "at": 0,
              "dx": 1.2783350187462759,
              "dy": 7.595890203378872
            },
            {
              "id": "p1",
              "ring": 0,
              "at": 0.22021124662426703,
              "dx": 0,
              "dy": 0
            },
            {
              "id": "p2",
              "ring": 0,
              "at": 0.4282791137074101,
              "dx": 4.307714383489923,
              "dy": 1.1846284498597583
            },
            {
              "id": "n1",
              "ring": 0,
              "at": 0.5219332894395075,
              "dx": -7.048984728461448,
              "dy": -4.738521546311233
            }
          ],
          "height": 113
        },
        "right-iris": {
          "shine": "sully",
          "width": 87
        },
        "right-upper": {
          "contourNodes": [
            {
              "id": "p2",
              "ring": 0,
              "at": 0.4282791137074101,
              "dx": -4.307714383489923,
              "dy": 1.1846284498597583
            },
            {
              "id": "p1",
              "ring": 0,
              "at": 0.220211246624267,
              "dx": 0,
              "dy": 0
            },
            {
              "id": "p0",
              "ring": 0,
              "at": 0,
              "dx": -1.2783350187462759,
              "dy": 7.595890203378872
            },
            {
              "id": "n1",
              "ring": 0,
              "at": 0.5219332894395077,
              "dx": 7.048984728461448,
              "dy": -4.738521546311233
            }
          ],
          "height": 113
        }
      }
    }
  };
}
