"""Doncaster houses drawn from what street photos show instead of from typical ones.

The first entries come from Mapillary street photos of May 2022 (by mander, CC BY-SA 4.0), checked against later public
photos. Each is keyed by a point inside the mapped outline, in metres from (13000, 3000).

floors, wall and roof colours, gable or hipped roof; garage: how wide its door is, 0 for none, negative for an open
carport of that width; at: how far along the front it starts; gc, door, trim colours; chimney colour or 0; solar 0 or 1.
A colour that is not in the shared list must be added to MORE_WALLS or MORE_ROOFS in doncaster.py, at the end."""
CREAM, WHITE, TAN, RED, STONE = '#e2ddd0', '#ecebe6', '#c98a5a', '#a0583c', '#cfcbc0'
SLATE, GREY, BROWN, BLUE = '#474b4f', '#74716c', '#8a5a48', '#5d6570'
def H(x, y, wall, roof, floors=1, gable=0, garage=0, **o): return dict(at=(x, y), wall=wall, roof=roof, floors=floors, gable=gable, garage=garage, own=o)

HOMES = [
    H(-110, 175, TAN, BROWN, garage=-3, chimney=0, solar=0),
    H(-83, 172, STONE, SLATE, garage=2.7, chimney=0, solar=0),
    H(-78, 194, CREAM, GREY, garage=5, trim='#2f5a4a', chimney=0, solar=0),
    H(-76, 222, TAN, SLATE, chimney=TAN, solar=1),
    H(-60, 240, RED, SLATE, garage=-5.4, chimney=0, solar=0),
    H(-42, 237, STONE, GREY, garage=-5.4, chimney=0, solar=0),
    H(-30, 213, STONE, SLATE, chimney=0, solar=1),
    H(-39, 160, CREAM, GREY, gable=1, garage=5, far=1, gc='#3f6076', trim='#ecebe6', chimney=CREAM, solar=0),
    H(-62, 127, RED, BROWN, garage=2.7, chimney=0, solar=0),
    H(-78, 126, '#7b5140', GREY, garage=-5.4, trim='#ecebe6', chimney=0, solar=0),
    H(-98, 127, CREAM, BLUE, garage=-5.4, chimney=0, solar=0),
    H(-116, 128, WHITE, BLUE, floors=2, gable=1, garage=-3, chimney=WHITE, solar=0, deck=0),
]
