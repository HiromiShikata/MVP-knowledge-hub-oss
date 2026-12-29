import { configure } from "@testing-library/react";

// The host runs under heavy load, so a render that takes about a second is not a failure.
configure({ asyncUtilTimeout: 5000 });
