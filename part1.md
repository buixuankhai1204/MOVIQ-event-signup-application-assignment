### 1. Describe a time the requirements were unclear. What did you do?

**Answer:**  
In a previous project about a broadcast ERP system, I received a big feature about managing the advertising programs put into the daily active programs, but some information or requirements were not good enough for me to start the implementation. So I had to write the design down into the white papers, write all the concerns about the business logic of this feature, and request a meeting with my boss to clarify these requirements and make some decisions about it.

---

### 2. Tell us about a time AI-generated code was wrong or risky. How did you catch it and what did you do?

**Answer:**  
I was using Claude Code to work on my projects. But in the beginning, some PRs didn't adapt well enough to query performance. So I had to verify all queries of each PR to make sure they were already good (avoiding N+1 queries, missing indexes, etc.). Then, I put my thoughts and my skills into our Claude verify skill to make sure this will not happen next time.

---

### 3. What is the fastest you have shipped something real? What did you choose to skip or defer to get there?

**Answer:**  
I shipped the equipment management module of this project in 1 week. This module allows end users to pick equipment, see equipment's history, check the state of each piece of equipment, and reserve equipment to use in the future. I chose to defer E2E testing, the edge cases of this module like data race conditions when 2 users pick 1 item at the same time, the potential of scalability, and the last one was initiating a simple UI with small effort to improve UI/UX.

---

### 4. How do you keep quality high when AI makes it easy to produce a lot of code quickly?

**Answer:**  
I try to build an AI workflow that suits our system. In this workflow, I have to make sure that all concerns of AI have been resolved by a human, all unit tests have to be meaningful and should be maintainable, we have a good architecture that helps AI understand the codebase, and we should have a phase for security checks, concurrency checks, and testing checks. And the important thing is: we can verify output in the UI, but the technology, stack, and potential issues have to be verified by me.
