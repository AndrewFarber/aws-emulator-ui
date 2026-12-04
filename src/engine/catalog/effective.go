package catalog

// rank orders levels by how much support they claim, for lowering. Unknown
// ranks highest: it claims nothing, so any observation is news.
var rank = map[Level]int{
	None:     0,
	Partial:  1,
	Works:    2,
	Verified: 3,
	Unknown:  4,
}

// lower returns the lower of two levels.
func lower(a, b Level) Level {
	if rank[b] < rank[a] {
		return b
	}
	return a
}

// Apply returns coverage with an observation of the same operation applied.
// An observation only lowers the level (rule 8): to none when the whole
// operation was refused, or to partial when the 501 named an input, which
// is then added to Refused.
func Apply(coverage Coverage, observation Observation) Coverage {
	if observation.Refused == nil {
		coverage.Level = lower(coverage.Level, None)
		return coverage
	}
	coverage.Level = lower(coverage.Level, Partial)
	refused := *observation.Refused
	for _, earlier := range coverage.Refused {
		if earlier == refused {
			return coverage
		}
	}
	coverage.Refused = append(append([]RefusedInput(nil), coverage.Refused...), refused)
	return coverage
}
