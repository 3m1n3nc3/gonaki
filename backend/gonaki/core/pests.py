from dataclasses import dataclass


@dataclass(frozen=True)
class PestRisk:
    """One entry of the regional pest and disease calendar for northern Nigeria."""

    crop: str
    name: str
    name_ha: str
    kind: str
    months: tuple[int, ...]
    signs: str
    checks: str


DEFAULT_PEST_CALENDAR: list[PestRisk] = [
    PestRisk("tomato", "Tomato leaf miner (Tuta absoluta)", "Kwarin tumatir (Tuta absoluta)", "pest", (11, 12, 1, 2, 3, 4),
             "Pale winding tunnels in leaves, leaves drying from the edges, small holes in young fruit.",
             "Open a few leaves against the light and look for tunnels with dark droppings inside."),
    PestRisk("tomato", "Whitefly and leaf curl virus", "Farin kuda da cutar nannaɗewar ganye", "pest", (2, 3, 4, 5),
             "Tiny white insects under leaves, yellow curled leaves, stunted plants.",
             "Shake a plant and watch for a cloud of white insects; check for curled yellow tops."),
    PestRisk("tomato", "Early blight", "Cutar ɗigon ganye", "disease", (7, 8, 9, 10),
             "Brown spots with rings on older leaves, starting low on the plant.",
             "Check the lowest leaves for brown ringed spots."),
    PestRisk("onion", "Onion thrips", "Ƙwarin albasa (thrips)", "pest", (1, 2, 3, 4),
             "Silvery streaks on leaves, leaf tips drying.",
             "Look deep between the leaves for tiny pale insects."),
    PestRisk("onion", "Purple blotch", "Cutar ɗigo mai ruwan shunayya", "disease", (12, 1, 2, 3),
             "Small white spots that grow into purple patches with yellow edges.",
             "Check older leaves after cool, dewy mornings."),
    PestRisk("pepper", "Aphids and whitefly", "Aphids da farin kuda", "pest", (1, 2, 3, 4),
             "Sticky leaves, curling, insects under leaves.",
             "Turn leaves over and look for clusters of small insects."),
    PestRisk("pepper", "Anthracnose", "Cutar ruɓewar 'ya'ya", "disease", (7, 8, 9),
             "Sunken dark spots on fruit.", "Check ripening fruit for sunken spots."),
    PestRisk("maize", "Fall armyworm", "Tsutsar sojoji (fall armyworm)", "pest", (6, 7, 8, 9),
             "Ragged holes in young leaves, sawdust-like droppings in the funnel.",
             "Look into the plant funnel for caterpillars and droppings."),
    PestRisk("maize", "Maize streak virus", "Cutar ratsin masara", "disease", (7, 8, 9),
             "Yellow streaks along the leaves, stunted plants.", "Look for broken yellow lines along young leaves."),
    PestRisk("rice", "Rice blast", "Cutar ƙonewar shinkafa", "disease", (7, 8, 9, 10),
             "Diamond-shaped grey spots on leaves, broken necks on panicles.",
             "Check leaves for grey spots with brown edges."),
    PestRisk("rice", "African rice gall midge", "Ƙudan shinkafa (gall midge)", "pest", (8, 9, 10),
             "Onion-like tubes instead of new shoots.", "Look for hollow tube shoots at the base."),
    PestRisk("rice", "Quelea birds", "Tsuntsayen jan baki (quelea)", "pest", (9, 10, 11, 3, 4),
             "Grain eaten from heads as the crop ripens.", "Watch the field at dawn and dusk during grain fill."),
    PestRisk("sorghum", "Stem borers", "Tsutsar kara", "pest", (7, 8, 9),
             "Dead hearts in young plants, holes in stems.", "Split a few wilted stems to look for larvae."),
    PestRisk("sorghum", "Striga (witchweed)", "Kudiji (striga)", "weed", (7, 8, 9),
             "Small plants with pink flowers at the base, crop yellowing and stunted.",
             "Walk the field and look for pink-flowered weeds near the stems."),
    PestRisk("millet", "Millet head miner", "Tsutsar kan gero", "pest", (8, 9),
             "Spiral marks on the millet head, empty grain.", "Check heads for spiral tracks."),
    PestRisk("millet", "Downy mildew", "Cutar fumfuna", "disease", (7, 8),
             "Yellow streaked leaves, white growth under leaves, heads turning leafy.",
             "Check young plants for streaked leaves after rain."),
    PestRisk("cowpea", "Maruca pod borer", "Tsutsar kwasfa (maruca)", "pest", (8, 9, 10),
             "Holes in flowers and pods, webbing.", "Open some pods and flowers to look for larvae."),
    PestRisk("groundnut", "Groundnut rosette", "Cutar rosette na gyada", "disease", (7, 8, 9),
             "Stunted bushy plants with yellow or mottled leaves.", "Look for patches of small bunched plants."),
    PestRisk("soybean", "Soybean rust", "Cutar tsatsa na waken soya", "disease", (8, 9),
             "Tan or brown specks under leaves, early leaf drop.", "Check the undersides of lower leaves."),
    PestRisk("wheat", "Aphids and rust", "Aphids da tsatsa", "pest", (1, 2),
             "Insects on ears and leaves, orange powder on leaves.", "Rub a leaf to see if orange powder comes off."),
]
