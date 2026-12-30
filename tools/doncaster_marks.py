"""Doncaster's larger buildings, read by eye from Bob Tan's aerial photos of April 2023 (Wikimedia Commons, CC BY 4.0).

at     a point inside the mapped outline, in metres from (13000, 3000)
parts  volumes: z from and to in metres above the ground, s the kind of wall (see app/houses.js), n storeys, c and c2 colours,
       cut a box to keep (left, bottom, right, top), inset metres in from the outline, on an outline of its own,
       front the sides that get the main treatment, end sides that are plain in the colour ec,
       signs (words, side, height, width, height of the board, colour, board, how far along)
Storeys and heights are counted from the photos where the map has none, so they can be a floor out."""
WHITE, PALE, DARK, STONE = '#ecebe6', '#d4d8dc', '#3f4247', '#bdb29a'
def M(x, y, wall, *parts, **o): return dict(at=(x, y), wall=wall, parts=list(parts), **o)
def P(z0, z1, s, n, c, **o): return dict(z=[z0, z1], s=s, n=n, c=c, **o)
def flats(x, y, n, c=WHITE, c2=DARK, **o): return M(x, y, c, P(0, round(n * 3.1 + .8, 1), 'flats', n, c, c2=c2), **o)
def office(x, y, n, c, c2='#39434b', **o): return M(x, y, c, P(0, round(n * 3.6 + .6, 1), 'office', n, c, c2=c2), **o)

MARKS = [
    # ---- Westfield Doncaster ----
    M(940, 640, '#8e8f8d',
      P(0, 11, 'panels', 2, '#8d8f8f', c2='#a59c8c', r='#b7b4aa', top='cars', only=(986, 495, 1200, 830)),
      P(0, 17, 'panels', 1, '#5f6163', c2='#6a6c6e', cut=(895, 742, 990, 830), r='#aaa79d', signs=[('MYER', 'w', 13.5, 13, 3.6, '#111111', '#f4f4f1', .62)]),
      P(0, 11.6, 'mall', 2, '#262322', c2='#b79a5e', cut=(880, 628, 935, 706), r='#c9c9c4', front='w', signs=[('Westfield', 'w', 9.2, 11, 2, '#e4572e', '#1d1b1b', .3)]),
      P(0, 11.4, 'deck', 4, '#c4c9c6', on=[(874.5, 604), (891.5, 528), (894.5, 489), (946, 489), (946, 604)], r='#b4b4af', front='w'),
      P(11.4, 27, 'panels', 1, '#b1ada2', c2='#75787b', on=[(875.5, 603), (892.5, 528), (895.5, 490), (945, 490), (945, 603)], r='#b9bab6', signs=[('VILLAGE CINEMAS', 'w', 23, 21, 3.2, '#f0b90b', '#8f8f8c', .2), ('rebel', 'w', 18.6, 8, 2.2, '#ffffff', '#15171a', .12)]),
      P(0, 21, 'copper', 1, '#5c3428', c2='#17181a', cut=(885, 440, 905, 489), r='#55352b'),
      P(0, 17, 'dark', 4, '#4a4d4f', c2='#2a2e31', cut=(886, 400, 1000, 489), r='#dfe0dc', top='plant'),
      P(0, 41, 'strip', 11, '#dcd7ca', on=[(884, 612), (910, 612), (910, 640), (884, 640)], r='#9a9a96', top='plant', signs=[('Westfield', 'w', 37.4, 15, 4.4, '#e4572e', '#161718', .45), ('Westfield', 'n', 37.4, 15, 4.4, '#e4572e', '#161718', .5)]),
      P(11, 17, 'pyramid', 1, '#dad8cf', c2='#5d87a8', on=[(925, 712), (949, 712), (949, 736), (925, 736)]),
      P(11, 16, 'vault', 14, '#d9dcda', c2='#6f98b3', on=[(938, 648), (953, 648), (953, 708), (938, 708)]),
      P(11, 15.5, 'vault', 10, '#e3e5e3', c2='#5d87a8', on=[(962, 500), (978, 500), (978, 548), (962, 548)]),
      low=11, roof='#b7b4aa'),
    M(1068, 604, '#b7b4aa', P(0, 11.3, 'deck', 3, '#c2c1ba', top='cars'), roof='#b7b4aa'),
    M(1086, 771, '#b7b4aa', P(0, 11.5, 'deck', 4, '#bdbdb7', top='cars'), roof='#b7b4aa'),
    M(1153, 746, '#b7b4aa', P(0, 9, 'deck', 3, '#c2c1ba', top='cars'), roof='#b7b4aa'),
    M(1016, 796, '#8d8f8f', P(0, 14, 'panels', 1, '#8d8f8f', c2='#7c7e7f'), roof='#aaa79d'),
    M(1037, 835, '#a6a59f', P(0, 13, 'deck', 4, '#bdbdb7', top='cars'), roof='#b7b4aa'),
    M(739, 664, '#cbb893', P(0, 4.6, 'pub', 1, '#cbb893', c2='#6b5a50', front='nes', signs=[('SHOPPINGTOWN HOTEL', 'e', 3.7, 12, 1.1, '#ffffff', '#3b2f2a')]), roof='#6b5a50'),
    # ---- the towers of Doncaster Hill ----
    M(733, 841, '#8f8e8b', P(0, 28, 'flats', 9, '#8f8e8b', c2=WHITE, cut=(600, 800, 738, 900)), P(0, 35, 'blank', 1, '#dcdcd8', cut=(738, 800, 750, 900)), P(0, 33, 'dark', 10, '#4a5054', c2='#20272b', cut=(750, 800, 900, 900))),
    M(772, 791, '#e2ddcf', P(0, 5, 'office', 1, '#e2ddcf', c2='#9fb6c0'), P(5, 25, 'flats', 6, '#e2ddcf', c2='#b0694f', inset=2.5), P(25, 29, 'vault', 1, '#c9c6bb', c2='#c9c6bb', inset=7), roof='#c9c6bb'),
    M(780, 745, '#dfdcd2', P(0, 5, 'office', 1, '#e2ddcf', c2='#9fb6c0'), P(5, 25, 'flats', 6, '#dfdcd2', c2='#868b92', inset=2.5), P(25, 30, 'vault', 1, '#8f9296', c2='#8f9296', inset=6), roof='#8f9296'),
    M(718, 773, '#cfc6b2', P(0, 13, 'flats', 4, '#cfc6b2', c2='#8d8a80'), roof='#8b8f90'),
    M(809, 539, PALE, P(0, 28, 'flats', 9, PALE, c2=DARK), P(28, 34, 'bands', 2, WHITE, c2='#8d979d', inset=4.5, top='plant')),
    M(820, 295, WHITE, P(0, 13, 'bands', 4, '#2b2d2f', c2='#20272b'), P(13, 32, 'bands', 6, WHITE, c2='#26313a'), P(32, 35.5, 'bands', 1, '#a88a4a', c2='#30383c', inset=3, top='plant')),
    M(855, 289, WHITE, P(0, 36, 'bands', 11, WHITE, c2='#41586a'), P(36, 38.5, 'blank', 1, '#e3e4e1', inset=6)),
    flats(834, 224, 10, PALE, '#5a6167'), flats(873, 178, 11, WHITE, '#6d7276'), flats(870, 224, 9, '#d9d5ca', DARK), flats(955, 147, 7, '#e3e0d8', '#8a6d52'),
    M(1025, 320, WHITE, P(0, 9, 'mall', 2, '#4c5054', c2='#8b959b', front='nw'), P(9, 42, 'bands', 11, WHITE, c2='#1f262b', inset=3.5, end='w', ec='#24282b', top='plant')),
    M(1121, 348, '#8f9696', P(0, 41, 'dark', 12, '#d8dbd8', c2='#1d2529', end='w', ec='#a5532f'), P(41, 44, 'blank', 1, '#ebebe7', inset=5)),
    M(1285, 285, WHITE, P(0, 39, 'flats', 12, WHITE, c2='#4b5054')), flats(1218, 291, 7, '#d5d2c9', '#9a4b36'), flats(1422, 261, 5, '#d5cfc2', '#6d6a64'),
    flats(1224, 574, 4, '#b9a58a', '#e4e3dd'), flats(1209, 518, 4, '#cfc6b2', '#8d8a80'), flats(1167, 586, 4, '#b9a58a', '#e4e3dd'), flats(1161, 860, 4, '#e3e0d8', '#6d7276'),
    flats(792, 147, 3, '#e3e0d8', '#8a6d52'), flats(841, 97, 3, WHITE, '#6d6a64'), flats(894, 92, 3, '#d5cfc2', '#6d6a64'),
    # ---- offices and showrooms ----
    office(1087, 418, 3, STONE, roof='#9d9c97'), office(786, 393, 3, '#c3c7ca'), office(751, 382, 3, '#c9ccce'), office(709, 371, 3, '#dcdddb'), office(660, 360, 3, '#d5d7d8'),
    office(818, 481, 2, '#8fa9c2'), office(785, 445, 2, '#aab6bd'), office(830, 430, 2, '#c3c7ca'), office(951, 213, 2, '#b9b4a6'),
    M(1199, 452, '#242629', P(0, 5.5, 'mall', 1, WHITE, c2='#2d3438', front='sw'), P(5.5, 14, 'dark', 2, '#2c2f32', c2='#1a1d20', top='plant'), roof='#5a5e62'),
    M(960, 282, '#2f56a6', P(0, 7, 'shed', 1, '#2f56a6', c2='#e8e8e4', front='w', signs=[('Officeworks', 'w', 5.4, 14, 2, '#ffffff', '#2f56a6')]), roof='#c4c8c8'),
    M(980, 312, '#e2c21a', P(0, 7, 'shed', 1, '#e2c21a', c2='#2b2b2b', front='nw', signs=[('Autobarn', 'n', 5.4, 12, 2, '#1a1a1a', '#e2c21a')]), roof='#c4c8c8'),
    M(687, 292, '#e07b2a', P(0, 5, 'shed', 1, '#e07b2a', c2='#e8e8e4', front='nw'), roof='#c4c8c8'), M(663, 284, '#e9bd1f', P(0, 5.7, 'shed', 1, '#e9bd1f', c2='#e8e8e4', front='nw'), roof='#c4c8c8'),
    # ---- civic ----
    M(1453, 414, '#aeb6ba', P(0, 12, 'glass', 3, '#c4c8c8', c2='#4d6675', top='plant', signs=[('MC²', 's', 10, 5, 2, '#ffffff', '#39434b')])),
    M(1568, 482, '#8d6a52', P(0, 7.6, 'office', 2, '#8d6a52', c2='#39434b', signs=[('MANNINGHAM', 's', 6.6, 9, 1, '#ffffff', '#5b4a40')]), roof='#9d9c97'),
    # ---- two newer homes, from street and aerial photos: one of timber and dark glass, and three townhouses still being built (their colours are guesses) ----
    M(-45, 134, '#7b5140', P(0, 6.8, 'dark', 2, '#77614e', c2='#343a40', end=[(.85, .53), (.52, -.85), (-.86, -.52)], ec='#77614e'), roof='#ecebe6'),
    M(-34, 187, WHITE, *[P(0, 6.7, 'office', 2, c, on=[(-43, y), (-28, y), (-27.4, y + 8.8), (-42.4, y + 8.8)]) for y, c in ((172.2, WHITE), (181.2, '#a9a7a1'), (190.2, WHITE))], roof='#d8dad8'),
]
